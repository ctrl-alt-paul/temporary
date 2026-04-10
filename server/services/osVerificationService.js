/**
 * @module osVerificationService
 * Verification flows for the AI review system. Two distinct operations:
 *
 *   1. verifyReview — fact-checks each recommendation against the actual
 *      file content. Returns Confirmed/Disputed/Needs Refinement per rec.
 *
 *   2. verifyChanges — checks proposed file edits for correctness and
 *      cross-file consistency. Returns per-file + cross-file verdicts.
 *
 * Both use managed prompt definitions and include a single retry with
 * parse-error feedback if the LLM's first response doesn't parse.
 *
 * Pass 4.3 + 4.4.
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as gatewayClient from './gatewayHttpClient.js'
import { NotFoundError } from '../utils/errors.js'
import { findWorkflowById } from './osWorkflowRegistry.js'
import { _expandWorkflow } from './osWorkflowQueryService.js'
import {
  VERIFY_REVIEW_KEY,
  VERIFY_CHANGES_KEY,
  VERIFY_REVIEW_PROMPT_DEFAULT,
  VERIFY_CHANGES_PROMPT_DEFAULT,
} from './osImportVerificationPrompts.js'

const MAX_TOKENS = 4096

/** Load a managed prompt, falling back to the hardcoded default. */
function loadPrompt(key, fallback) {
  try {
    const def = defRepo.findByKey(key)
    if (!def?.current_version_id) return fallback
    const v = defRepo.findVersionById(def.current_version_id)
    return v?.content_body || fallback
  } catch {
    return fallback
  }
}

/**
 * Call the LLM via sendAndStream (keeps proxy alive) and collect the
 * full response text. Calls onChunk for SSE progress.
 */
async function streamLlmCall(gateway, sessionKey, systemPrompt, userPrompt, opts = {}) {
  const composite = `${systemPrompt}\n\n${userPrompt}`
  const result = await gateway.sendAndStream(
    sessionKey,
    composite,
    {
      model: opts.model ?? null,
      onDelta: (chunk) => { try { opts.onChunk?.(chunk) } catch { /* swallow */ } },
    },
  )
  return result
}

// ─── verify review ──────────────────────────────────────────────────────

/**
 * Fact-check recommendations against actual workflow member content.
 * Uses streaming to avoid proxy timeouts. Includes one retry on parse failure.
 *
 * @param {string} workflowId
 * @param {Array} recommendations
 * @param {object} [opts]
 * @param {string} [opts.model]
 * @param {object} [opts.gateway]
 * @param {function} [opts.onChunk] — SSE progress callback
 */
export async function verifyReview(workflowId, recommendations, opts = {}) {
  const entry = findWorkflowById(workflowId)
  if (!entry) throw new NotFoundError('workflow', workflowId)

  const expanded = _expandWorkflow(entry)
  const realMembers = expanded.members.filter((m) => !m.missing && m.definition_id)

  const memberContent = realMembers.map((m) => {
    const def = defRepo.findById(m.definition_id)
    const ver = def?.current_version_id ? defRepo.findVersionById(def.current_version_id) : null
    return { key: m.key, title: m.title, definition_id: m.definition_id, content: ver?.content_body ?? '' }
  })

  const prompt = buildVerifyReviewPrompt(recommendations, memberContent)
  const systemPrompt = loadPrompt(VERIFY_REVIEW_KEY, VERIFY_REVIEW_PROMPT_DEFAULT)
  const gateway = opts.gateway ?? gatewayClient
  const sessionKey = `os-verify-review:${workflowId}:${Date.now()}`

  // First attempt
  let result
  try {
    result = await streamLlmCall(gateway, sessionKey, systemPrompt, prompt, opts)
  } catch (err) {
    return { verdicts: [], error: `Verification failed: ${err?.message ?? 'unknown'}` }
  }
  if (!result?.text) {
    return { verdicts: [], error: 'Verification returned empty response' }
  }

  const parsed = parseVerifyReviewResponse(result.text, recommendations)
  if (!parsed.error) return parsed

  // Retry once with parse-error feedback
  const retryPrompt = `Your previous response could not be parsed.\n` +
    `Error: ${parsed.error}\n\n` +
    `Your raw response was:\n${result.text.slice(0, 500)}\n\n` +
    `Please try again. Wrap your JSON response in <verification>...</verification> tags.\n` +
    `The JSON must be: {"verdicts":[{"id":"rec_id","verdict":"confirmed|disputed|needs_refinement","evidence":"...","reasoning":"...","refinement":"..."}]}\n\n` +
    prompt

  try {
    const retryResult = await streamLlmCall(gateway, `${sessionKey}-retry`, systemPrompt, retryPrompt, opts)
    if (retryResult?.text) {
      const retryParsed = parseVerifyReviewResponse(retryResult.text, recommendations)
      if (!retryParsed.error) return retryParsed
      return { ...retryParsed, raw_text: retryResult.text }
    }
  } catch { /* retry failed, return original error */ }

  return { ...parsed, raw_text: result.text }
}

function buildVerifyReviewPrompt(recommendations, memberContent) {
  const lines = []
  lines.push('# Verify Review Request')
  lines.push('')
  lines.push(`You are verifying ${recommendations.length} AI-generated recommendations against the actual file content.`)
  lines.push('')

  lines.push('## Actual file content (current published versions)')
  lines.push('')
  for (const m of memberContent) {
    lines.push(`### ${m.key} — ${m.title}`)
    lines.push(`*definition_id: ${m.definition_id}*`)
    lines.push('```')
    lines.push(m.content || '(empty)')
    lines.push('```')
    lines.push('')
  }

  lines.push('## Recommendations to verify')
  lines.push('')
  for (const rec of recommendations) {
    lines.push(`### Recommendation ${rec.id}`)
    lines.push(`- **Kind**: ${rec.kind}`)
    lines.push(`- **Title**: ${rec.title}`)
    lines.push(`- **Target**: ${rec.target_definition_key ?? rec.target_definition_id ?? 'unspecified'}`)
    lines.push(`- **Description**: ${rec.description}`)
    lines.push('')
  }

  lines.push('Verify each recommendation and respond with verdicts in <verification> tags.')
  return lines.join('\n')
}

function parseVerifyReviewResponse(text, recommendations) {
  const tagMatch = text.match(/<verification>([\s\S]*?)<\/verification>/i)
  const jsonStr = tagMatch ? tagMatch[1] : text

  let parsed
  try { parsed = JSON.parse(jsonStr.trim()) } catch {
    return { verdicts: [], raw_text: text, error: 'Could not parse verification response — JSON was invalid' }
  }

  const verdicts = Array.isArray(parsed?.verdicts) ? parsed.verdicts : []
  if (verdicts.length === 0 && recommendations.length > 0) {
    return { verdicts: [], raw_text: text, error: 'Parsed JSON but verdicts array was empty' }
  }

  const result = recommendations.map((rec) => {
    const verdict = verdicts.find((v) => v.id === rec.id) ?? {}
    return {
      recommendation_id: rec.id,
      verdict: ['confirmed', 'disputed', 'needs_refinement'].includes(verdict.verdict) ? verdict.verdict : 'unverified',
      evidence: verdict.evidence ?? null,
      reasoning: verdict.reasoning ?? null,
      refinement: verdict.refinement ?? null,
    }
  })

  return { verdicts: result, raw_text: text }
}

// ─── verify changes ─────────────────────────────────────────────────────

/**
 * Check proposed file edits for correctness and cross-file consistency.
 * Uses streaming to avoid proxy timeouts. Includes one retry on parse failure.
 */
export async function verifyChanges(workflowId, changes, opts = {}) {
  const entry = findWorkflowById(workflowId)
  if (!entry) throw new NotFoundError('workflow', workflowId)

  const prompt = buildVerifyChangesPrompt(changes)
  const systemPrompt = loadPrompt(VERIFY_CHANGES_KEY, VERIFY_CHANGES_PROMPT_DEFAULT)
  const gateway = opts.gateway ?? gatewayClient
  const sessionKey = `os-verify-changes:${workflowId}:${Date.now()}`

  // First attempt
  let result
  try {
    result = await streamLlmCall(gateway, sessionKey, systemPrompt, prompt, opts)
  } catch (err) {
    return { files: [], cross_file: null, error: `Verification failed: ${err?.message ?? 'unknown'}` }
  }
  if (!result?.text) {
    return { files: [], cross_file: null, error: 'Verification returned empty response' }
  }

  const parsed = parseVerifyChangesResponse(result.text, changes)
  if (!parsed.error) return parsed

  // Retry once with parse-error feedback
  const retryPrompt = `Your previous response could not be parsed.\n` +
    `Error: ${parsed.error}\n\n` +
    `Your raw response was:\n${result.text.slice(0, 500)}\n\n` +
    `Please try again. Wrap your JSON in <verification>...</verification> tags.\n` +
    `Format: {"files":[{"definition_key":"...","verdict":"pass|has_issues","issues":[]}],"cross_file":{"verdict":"pass|has_issues","issues":[]}}\n\n` +
    prompt

  try {
    const retryResult = await streamLlmCall(gateway, `${sessionKey}-retry`, systemPrompt, retryPrompt, opts)
    if (retryResult?.text) {
      const retryParsed = parseVerifyChangesResponse(retryResult.text, changes)
      if (!retryParsed.error) return retryParsed
      return { ...retryParsed, raw_text: retryResult.text }
    }
  } catch { /* retry failed */ }

  return { ...parsed, raw_text: result.text }
}

function buildVerifyChangesPrompt(changes) {
  const lines = []
  lines.push('# Verify Proposed Changes')
  lines.push('')
  lines.push(`You are verifying proposed changes to ${changes.length} file(s) that are part of the same workflow.`)
  lines.push('These files are linked and must work together.')
  lines.push('')

  for (const change of changes) {
    if (!change.edited) continue
    lines.push(`## ${change.definition_key} — ${change.definition_title}`)
    lines.push('')
    lines.push('### Original (v' + change.version_number + ')')
    lines.push('```')
    lines.push(change.original)
    lines.push('```')
    lines.push('')
    lines.push('### Proposed')
    lines.push('```')
    lines.push(change.edited)
    lines.push('```')
    lines.push('')
  }

  lines.push('Check each file individually, then check cross-file consistency.')
  lines.push('Respond with verdicts in <verification> tags.')
  return lines.join('\n')
}

function parseVerifyChangesResponse(text, changes) {
  const tagMatch = text.match(/<verification>([\s\S]*?)<\/verification>/i)
  const jsonStr = tagMatch ? tagMatch[1] : text

  let parsed
  try { parsed = JSON.parse(jsonStr.trim()) } catch {
    return { files: [], cross_file: null, raw_text: text, error: 'Could not parse verification response — JSON was invalid' }
  }

  const files = Array.isArray(parsed?.files) ? parsed.files : []
  const crossFile = parsed?.cross_file ?? null

  const fileVerdicts = changes
    .filter((c) => c.edited)
    .map((change) => {
      const match = files.find((f) => f.definition_key === change.definition_key) ?? {}
      return {
        definition_key: change.definition_key,
        definition_id: change.definition_id,
        verdict: ['pass', 'has_issues'].includes(match.verdict) ? match.verdict : 'unverified',
        issues: Array.isArray(match.issues) ? match.issues : [],
      }
    })

  return {
    files: fileVerdicts,
    cross_file: crossFile ? {
      verdict: crossFile.verdict ?? 'unverified',
      issues: Array.isArray(crossFile.issues) ? crossFile.issues : [],
    } : null,
    raw_text: text,
  }
}
