/**
 * @module osWorkflowChangeService
 * Single-call change generation and verification for workflow reviews.
 *
 * Architecture: ONE LLM call sees ALL workflow member files together +
 * the accepted recommendations. Returns ALL edited files in one response.
 * No per-file isolation — the agent understands the full context.
 *
 * Similarly, verification sees ALL files (original + changed + unchanged)
 * in a single call for cross-file consistency.
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as gatewayClient from './gatewayHttpClient.js'
import { NotFoundError } from '../utils/errors.js'
import { findWorkflowById } from './osWorkflowRegistry.js'
import { _expandWorkflow } from './osWorkflowQueryService.js'
import {
  VERIFY_CHANGES_KEY,
  VERIFY_CHANGES_PROMPT_DEFAULT,
} from './osImportVerificationPrompts.js'
import {
  AI_APPLY_SYSTEM_KEY,
  AI_APPLY_SYSTEM_PROMPT_DEFAULT,
} from './osImportAiPrompts.js'

const MAX_TOKENS = 16384

/** Load a managed prompt with fallback. */
function loadPrompt(key, fallback) {
  try {
    const def = defRepo.findByKey(key)
    if (!def?.current_version_id) return fallback
    const v = defRepo.findVersionById(def.current_version_id)
    return v?.content_body || fallback
  } catch { return fallback }
}

/**
 * Load all workflow member files with their current published content.
 * Returns a flat array usable by both generate and verify.
 */
function loadWorkflowFiles(workflowId) {
  const entry = findWorkflowById(workflowId)
  if (!entry) throw new NotFoundError('workflow', workflowId)
  const expanded = _expandWorkflow(entry)
  return expanded.members
    .filter((m) => !m.missing && m.definition_id)
    .map((m) => {
      const def = defRepo.findById(m.definition_id)
      const ver = def?.current_version_id ? defRepo.findVersionById(def.current_version_id) : null
      return {
        definition_id: m.definition_id,
        key: m.key,
        title: m.title ?? m.key,
        type: m.type,
        role: m.role,
        version_id: ver?.id ?? null,
        version_number: ver?.version_number ?? null,
        content: ver?.content_body ?? '',
      }
    })
}

// ─── generate all changes (single call) ─────────────────────────────────

/**
 * Generate edits for ALL affected files in a single LLM call.
 * The agent sees every workflow member file + all accepted recommendations.
 *
 * @param {string} workflowId
 * @param {Array} recommendations — accepted recs (with any refinements merged)
 * @param {object} [opts]
 * @param {string} [opts.model]
 * @param {object} [opts.gateway]
 * @param {Array}  [opts.feedback] — issues from a previous verify iteration
 * @returns {{ changes: Array, allFiles: Array }}
 */
export async function generateAllChanges(workflowId, recommendations, opts = {}) {
  const allFiles = loadWorkflowFiles(workflowId)
  const gateway = opts.gateway ?? gatewayClient
  const model = opts.model ?? null
  const feedback = opts.feedback ?? null

  const systemPrompt = loadPrompt(AI_APPLY_SYSTEM_KEY, AI_APPLY_SYSTEM_PROMPT_DEFAULT)
  const prompt = buildGeneratePrompt(allFiles, recommendations, feedback)
  const runId = Math.random().toString(36).slice(2, 10)
  const sessionKey = opts.sessionKey ?? `agent:generate:workflow-${workflowId}:run-${runId}`

  const result = await gateway.chatCompletion(
    sessionKey,
    [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }],
    { model, maxTokens: MAX_TOKENS },
  )

  if (result?.error || !result?.text) {
    throw Object.assign(new Error(`Generate failed: ${result?.error || 'empty response'}`), { code: 'GENERATE_FAILED' })
  }

  const editedFiles = parseMultiFileResponse(result.text)
  const changes = []

  for (const file of allFiles) {
    const edited = editedFiles.get(file.key)
    if (!edited) continue // not changed
    const diff = computeLineDiff(file.content, edited)
    changes.push({
      definition_id: file.definition_id,
      definition_key: file.key,
      definition_title: file.title,
      version_id: file.version_id,
      version_number: file.version_number,
      original: file.content,
      edited,
      diff,
    })
  }

  return {
    changes,
    total_definitions: changes.length,
    usage: result.usage ?? null,
    raw_text: result.text,
    session_key: sessionKey,
  }
}

function buildGeneratePrompt(allFiles, recommendations, feedback) {
  const lines = []
  lines.push('# Generate Changes — All Files')
  lines.push('')
  lines.push(`You are editing files that are part of the same workflow. They work together.`)
  lines.push(`Below are ALL ${allFiles.length} files in this workflow, followed by the recommendations to implement.`)
  lines.push('')
  lines.push('**CRITICAL**: Edit ONLY the files that the recommendations target. Return ONLY changed files.')
  lines.push('For each changed file, wrap the complete edited content in:')
  lines.push('`<file key="definition/key">...entire edited content...</file>`')
  lines.push('Do NOT return files that have no changes. Do NOT add commentary outside the file tags.')
  lines.push('')

  if (feedback) {
    lines.push('## ⚠️ Previous Attempt Had Issues')
    lines.push('A previous attempt to generate these changes was rejected because of the issues below.')
    lines.push('You MUST fix these issues in this attempt:')
    lines.push('')
    if (feedback.file_issues) {
      for (const fi of feedback.file_issues) {
        lines.push(`### ${fi.definition_key}`)
        for (const issue of fi.issues) lines.push(`- ${issue}`)
        lines.push('')
      }
    }
    if (feedback.cross_file_issues?.length) {
      lines.push('### Cross-file issues')
      for (const issue of feedback.cross_file_issues) lines.push(`- ${issue}`)
      lines.push('')
    }
    lines.push('---')
    lines.push('')
  }

  lines.push('## Workflow Files')
  lines.push('')
  for (const f of allFiles) {
    lines.push(`### ${f.key} — ${f.title}`)
    lines.push(`*role: ${f.role} · type: ${f.type} · definition_id: ${f.definition_id}*`)
    lines.push('```')
    lines.push(f.content || '(empty)')
    lines.push('```')
    lines.push('')
  }

  lines.push('## Recommendations to Implement')
  lines.push('')
  for (const rec of recommendations) {
    lines.push(`### [${rec.kind}] ${rec.title}`)
    lines.push(`Target: ${rec.target_definition_key ?? rec.target_definition_id ?? 'unspecified'}`)
    lines.push(rec.description)
    lines.push('')
  }

  return lines.join('\n')
}

/**
 * Parse the multi-file response. Expects `<file key="...">content</file>` blocks.
 * Returns a Map of key → edited content.
 */
function parseMultiFileResponse(text) {
  const files = new Map()
  const regex = /<file\s+key="([^"]+)">([\s\S]*?)<\/file>/gi
  let match
  while ((match = regex.exec(text)) !== null) {
    files.set(match[1], match[2].trim())
  }
  return files
}

// ─── verify all changes (single call) ───────────────────────────────────

/**
 * Verify proposed changes with full workflow context — ALL files (original
 * + changed + unchanged) in a single call.
 *
 * @param {string} workflowId
 * @param {Array} changes — from generateAllChanges
 * @param {object} [opts]
 * @returns {{ files, cross_file, all_pass }}
 */
export async function verifyAllChanges(workflowId, changes, opts = {}) {
  const allFiles = loadWorkflowFiles(workflowId)
  const gateway = opts.gateway ?? gatewayClient
  const model = opts.model ?? null

  const systemPrompt = loadPrompt(VERIFY_CHANGES_KEY, VERIFY_CHANGES_PROMPT_DEFAULT)
  const prompt = buildVerifyPrompt(allFiles, changes)
  const runId = Math.random().toString(36).slice(2, 10)
  const sessionKey = opts.sessionKey ?? `agent:verify:workflow-${workflowId}:run-${runId}`

  const result = await gateway.chatCompletion(
    sessionKey,
    [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }],
    { model, maxTokens: MAX_TOKENS },
  )

  if (result?.error || !result?.text) {
    return { files: [], cross_file: null, all_pass: false, error: `Verification failed: ${result?.error || 'empty'}`, raw_text: null }
  }

  return parseVerifyResponse(result.text, changes)
}

function buildVerifyPrompt(allFiles, changes) {
  const changedKeys = new Set(changes.map((c) => c.definition_key))
  const lines = []
  lines.push('# Verify Proposed Changes — Full Workflow Context')
  lines.push('')
  lines.push('You are verifying proposed changes to files that are part of the same workflow.')
  lines.push('Below you see ALL files: changed files show both original and proposed versions;')
  lines.push('unchanged files show their current content for reference.')
  lines.push('')

  lines.push('## Changed Files')
  lines.push('')
  for (const change of changes) {
    lines.push(`### ${change.definition_key} — ${change.definition_title}`)
    lines.push('**Original:**')
    lines.push('```')
    lines.push(change.original)
    lines.push('```')
    lines.push('**Proposed:**')
    lines.push('```')
    lines.push(change.edited)
    lines.push('```')
    lines.push('')
  }

  const unchanged = allFiles.filter((f) => !changedKeys.has(f.key))
  if (unchanged.length > 0) {
    lines.push('## Unchanged Files (for cross-reference)')
    lines.push('')
    for (const f of unchanged) {
      lines.push(`### ${f.key} — ${f.title}`)
      lines.push('```')
      lines.push(f.content || '(empty)')
      lines.push('```')
      lines.push('')
    }
  }

  lines.push('Check each changed file, then check cross-file consistency with ALL files.')
  lines.push('Respond in <verification> tags with JSON:')
  lines.push('```')
  lines.push('{"files":[{"definition_key":"...","verdict":"pass|has_issues","issues":[]}],"cross_file":{"verdict":"pass|has_issues","issues":[]}}')
  lines.push('```')
  return lines.join('\n')
}

function parseVerifyResponse(text, changes) {
  const tagMatch = text.match(/<verification>([\s\S]*?)<\/verification>/i)
  const jsonStr = tagMatch ? tagMatch[1] : text
  let parsed
  try { parsed = JSON.parse(jsonStr.trim()) } catch {
    return { files: [], cross_file: null, all_pass: false, error: 'Could not parse verification response', raw_text: text }
  }

  const files = Array.isArray(parsed?.files) ? parsed.files : []
  const crossFile = parsed?.cross_file ?? null

  const fileVerdicts = changes.map((change) => {
    const match = files.find((f) => f.definition_key === change.definition_key) ?? {}
    return {
      definition_key: change.definition_key,
      definition_id: change.definition_id,
      verdict: ['pass', 'has_issues'].includes(match.verdict) ? match.verdict : 'unverified',
      issues: Array.isArray(match.issues) ? match.issues : [],
    }
  })

  const allFilesPass = fileVerdicts.every((f) => f.verdict === 'pass')
  const crossFilePass = !crossFile || crossFile.verdict === 'pass'
  const allPass = allFilesPass && crossFilePass

  return {
    files: fileVerdicts,
    cross_file: crossFile ? {
      verdict: crossFile.verdict ?? 'unverified',
      issues: Array.isArray(crossFile.issues) ? crossFile.issues : [],
    } : null,
    all_pass: allPass,
    raw_text: text,
  }
}

// ─── diff helper ─────────────────────────────────────────────────────────

function computeLineDiff(original, edited) {
  const origLines = (original ?? '').split('\n')
  const editLines = (edited ?? '').split('\n')
  const diff = []
  let oi = 0
  let ei = 0
  while (oi < origLines.length || ei < editLines.length) {
    if (oi < origLines.length && ei < editLines.length && origLines[oi] === editLines[ei]) {
      diff.push({ kind: 'unchanged', line: origLines[oi] })
      oi++; ei++
    } else if (ei < editLines.length && (oi >= origLines.length || !editLines.slice(ei + 1, ei + 5).includes(origLines[oi]))) {
      diff.push({ kind: 'added', line: editLines[ei] })
      ei++
    } else if (oi < origLines.length) {
      diff.push({ kind: 'removed', line: origLines[oi] })
      oi++
    }
  }
  return diff
}
