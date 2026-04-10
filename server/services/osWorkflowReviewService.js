/**
 * @module osWorkflowReviewService
 * Manages the lifecycle of persisted workflow reviews. Wraps
 * osWorkflowAiReview.reviewWorkflow(Stream) with DB persistence so
 * the AI Review tab can show history across sessions.
 *
 * Pass 3.3 of the visual-parity sweep.
 */
import { randomUUID } from 'node:crypto'
import * as repo from '../repos/osWorkflowReviewRepo.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as aiReviewService from './osAiReviewService.js'
import * as workflowAiReview from './osWorkflowAiReview.js'
import * as versionService from './osVersionService.js'
import { NotFoundError } from '../utils/errors.js'
import { findWorkflowById } from './osWorkflowRegistry.js'

/**
 * Generate a high-level markdown summary from the parsed recommendations.
 * This is NOT a copy of the recommendations — it identifies themes,
 * patterns, and priorities so the user gets a quick overview before
 * diving into the individual recommendation cards below.
 */
function generateReport(result) {
  const lines = []
  lines.push(`# Review Summary`)
  lines.push(`**${result.workflow_title}** — ${result.mode} review`)
  if (result.model) lines.push(`Model: ${result.model} · ${new Date(result.generated_at).toLocaleString()}`)
  else lines.push(`${new Date(result.generated_at).toLocaleString()}`)
  lines.push('')

  const recs = result.recommendations ?? []
  if (recs.length === 0) {
    lines.push('**No issues found.** The workflow looks healthy.')
    if (result.notice) lines.push(`\n> ${result.notice}`)
    return lines.join('\n')
  }

  // ── Classify findings into themes ──
  const themes = classifyThemes(recs)
  const groupByTarget = groupByKey(recs, (r) => r.target_definition_key ?? 'unattributed')
  const kindCounts = countBy(recs, (r) => r.kind)

  // Overview paragraph
  lines.push(`Found **${recs.length}** issue${recs.length !== 1 ? 's' : ''}` +
    ` across **${groupByTarget.size}** definition${groupByTarget.size !== 1 ? 's' : ''}. ` +
    `Breakdown: ${Object.entries(kindCounts).map(([k, c]) => `${c} ${k.replace('_', ' ')}${c !== 1 ? 's' : ''}`).join(', ')}.`)
  lines.push('')

  // ── Key themes ──
  if (themes.length > 0) {
    lines.push('## Key Themes')
    lines.push('')
    for (const theme of themes) {
      lines.push(`### ${theme.icon} ${theme.title}`)
      lines.push(theme.summary)
      lines.push(`*Affects ${theme.count} finding${theme.count !== 1 ? 's' : ''}` +
        (theme.members.length > 0 ? ` across: ${theme.members.join(', ')}` : '') + '*')
      lines.push('')
    }
  }

  // ── Most affected definitions (top 3) ──
  const sorted = [...groupByTarget.entries()].sort((a, b) => b[1].length - a[1].length)
  if (sorted.length > 1) {
    lines.push('## Most Affected')
    lines.push('')
    for (const [key, groupRecs] of sorted.slice(0, 3)) {
      const kinds = countBy(groupRecs, (r) => r.kind)
      const kindStr = Object.entries(kinds).map(([k, c]) => `${c} ${k.replace('_', ' ')}`).join(', ')
      lines.push(`- **${key}** — ${groupRecs.length} issue${groupRecs.length !== 1 ? 's' : ''} (${kindStr})`)
    }
    lines.push('')
  }

  // ── Priority actions ──
  const edits = recs.filter((r) => r.kind === 'edit_content' || r.kind === 'rewrite')
  const additions = recs.filter((r) => r.kind === 'add_section')
  lines.push('## Priority Actions')
  lines.push('')
  if (edits.length > 0) {
    lines.push(`1. **Fix ${edits.length} content issue${edits.length !== 1 ? 's' : ''}** — these are edits to existing definitions that address contradictions or missing instructions.`)
  }
  if (additions.length > 0) {
    lines.push(`${edits.length > 0 ? '2' : '1'}. **Add content to ${additions.length} definition${additions.length !== 1 ? 's' : ''}** — these definitions have metadata but no content body, meaning the system references them without documenting their contract.`)
  }
  lines.push(`${edits.length > 0 && additions.length > 0 ? '3' : '2'}. Review each recommendation below, accept or dismiss, then approve the proposed changes.`)
  lines.push('')

  return lines.join('\n')
}

/** Identify recurring themes across recommendations. */
function classifyThemes(recs) {
  const themes = []
  const missingContent = recs.filter((r) =>
    r.kind === 'add_section' && (r.title?.toLowerCase().includes('missing content') || r.description?.toLowerCase().includes('no content_body')))
  if (missingContent.length >= 2) {
    themes.push({
      icon: '📭',
      title: 'Missing Content Bodies',
      summary: `${missingContent.length} definitions have metadata (title, type, bindings) but no actual content body. These are effectively placeholder definitions — the system knows they exist but can't use them for review, validation, or agent guidance.`,
      count: missingContent.length,
      members: [...new Set(missingContent.map((r) => r.target_definition_key).filter(Boolean))],
    })
  }

  const contradictions = recs.filter((r) =>
    r.description?.toLowerCase().includes('contradict') || r.description?.toLowerCase().includes('conflict') ||
    r.description?.toLowerCase().includes('omit') || r.description?.toLowerCase().includes('does not match'))
  if (contradictions.length >= 2) {
    themes.push({
      icon: '⚡',
      title: 'Cross-Member Contradictions',
      summary: `${contradictions.length} findings identify places where one member's instructions conflict with or fail to align with another member's expectations. These mismatches can cause agents to produce output that looks correct to one definition but fails validation by another.`,
      count: contradictions.length,
      members: [...new Set(contradictions.map((r) => r.target_definition_key).filter(Boolean))],
    })
  }

  const formatGaps = recs.filter((r) =>
    r.description?.toLowerCase().includes('format') || r.description?.toLowerCase().includes('parser') ||
    r.description?.toLowerCase().includes('pattern') || r.description?.toLowerCase().includes('marker'))
  if (formatGaps.length >= 2 && formatGaps !== contradictions) {
    themes.push({
      icon: '🔗',
      title: 'Format / Parser Misalignment',
      summary: `${formatGaps.length} findings relate to disconnect between what agents are told to produce and what parsers expect to consume. When the prompt format doesn't match the parser contract, automation silently fails.`,
      count: formatGaps.length,
      members: [...new Set(formatGaps.map((r) => r.target_definition_key).filter(Boolean))],
    })
  }

  // Catch-all for any remaining patterns
  const notes = recs.filter((r) => r.kind === 'note')
  if (notes.length >= 3 && themes.length === 0) {
    themes.push({
      icon: '📝',
      title: 'General Observations',
      summary: `${notes.length} observations about the workflow's structure, coverage, or documentation. These are informational findings that may not require immediate action but highlight areas for improvement.`,
      count: notes.length,
      members: [],
    })
  }

  return themes
}

function groupByKey(items, keyFn) {
  const map = new Map()
  for (const item of items) {
    const key = keyFn(item)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(item)
  }
  return map
}

function countBy(items, keyFn) {
  const counts = {}
  for (const item of items) {
    const key = keyFn(item)
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

// ─── public API ──────────────────────────────────────────────────────────

/** List all reviews for a workflow, newest first. */
export function listReviews(workflowId) {
  if (!findWorkflowById(workflowId)) throw new NotFoundError('workflow', workflowId)
  const rows = repo.findByWorkflowId(workflowId)
  return {
    workflow_id: workflowId,
    reviews: rows.map(toSummary),
  }
}

/** Save verification verdicts (Step 2) on a review record. */
export function saveVerdicts(reviewId, verdicts) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)
  repo.updateFields(reviewId, { verdicts_json: JSON.stringify(verdicts) })
  return { review_id: reviewId, verdict_count: verdicts.length }
}

/** Update the progress text on a review (polled by the frontend). */
export function setProgress(reviewId, text) {
  repo.updateFields(reviewId, { progress_text: text })
}

/** Save verify-changes results (Step 4) on a review record. */
export function saveVerifyChanges(reviewId, result) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)
  repo.updateFields(reviewId, { verify_changes_json: JSON.stringify(result) })
  return { review_id: reviewId }
}

/** Get a single review by id. */
export function getReview(reviewId) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)
  return { review: toDetail(row) }
}

/**
 * Start a persisted streaming review. Creates a 'running' record,
 * streams the LLM call, then updates the record on completion.
 * Returns the review id immediately so the UI can poll or subscribe.
 */
export async function startReviewStream(workflowId, opts = {}, onChunk) {
  if (!findWorkflowById(workflowId)) throw new NotFoundError('workflow', workflowId)

  const reviewId = randomUUID()
  repo.create({
    id: reviewId,
    workflow_id: workflowId,
    model: opts.model ?? null,
    mode: opts.mode ?? 'default',
    scope: opts.scope ?? 'none',
    status: 'running',
    member_count: 0,
  })

  try {
    const result = await workflowAiReview.reviewWorkflowStream(
      workflowId,
      opts,
      onChunk,
    )

    const report = generateReport(result)
    repo.updateFields(reviewId, {
      status: 'completed',
      source: result.source,
      raw_text: result.raw_text,
      recommendations: JSON.stringify(result.recommendations ?? []),
      report_markdown: report,
      member_count: result.member_count ?? 0,
      evidence_summary: result.evidence_summary ? JSON.stringify(result.evidence_summary) : null,
      usage: result.usage ? JSON.stringify(result.usage) : null,
      completed_at: new Date().toISOString(),
    })

    return { ...result, review_id: reviewId, report_markdown: report }
  } catch (err) {
    repo.updateFields(reviewId, {
      status: 'failed',
      error_message: err.message ?? 'Unknown error',
      completed_at: new Date().toISOString(),
    })
    throw err
  }
}

/** Start a persisted sync review (non-streaming). */
export async function startReview(workflowId, opts = {}) {
  if (!findWorkflowById(workflowId)) throw new NotFoundError('workflow', workflowId)

  const reviewId = randomUUID()
  repo.create({
    id: reviewId,
    workflow_id: workflowId,
    model: opts.model ?? null,
    mode: opts.mode ?? 'default',
    scope: opts.scope ?? 'none',
    status: 'running',
    member_count: 0,
  })

  try {
    const result = await workflowAiReview.reviewWorkflow(workflowId, opts)
    const report = generateReport(result)
    repo.updateFields(reviewId, {
      status: 'completed',
      source: result.source,
      raw_text: result.raw_text,
      recommendations: JSON.stringify(result.recommendations ?? []),
      report_markdown: report,
      member_count: result.member_count ?? 0,
      evidence_summary: result.evidence_summary ? JSON.stringify(result.evidence_summary) : null,
      usage: result.usage ? JSON.stringify(result.usage) : null,
      completed_at: new Date().toISOString(),
    })
    return { ...result, review_id: reviewId, report_markdown: report }
  } catch (err) {
    repo.updateFields(reviewId, {
      status: 'failed',
      error_message: err.message ?? 'Unknown error',
      completed_at: new Date().toISOString(),
    })
    throw err
  }
}

// ─── second opinion ─────────────────────────────────────────────────────

/**
 * Run a "second opinion" review that takes the original review's report
 * and recommendations as context, and asks a (potentially different)
 * model to verify, challenge, or refine the proposed changes.
 *
 * Returns a standard review result with its own recommendations.
 */
export async function secondOpinion(originalReviewId, opts = {}) {
  const row = repo.findById(originalReviewId)
  if (!row) throw new NotFoundError('workflow_review', originalReviewId)
  if (!findWorkflowById(row.workflow_id)) throw new NotFoundError('workflow', row.workflow_id)

  const originalRecs = safeParse(row.recommendations) ?? []
  const originalReport = row.report_markdown ?? ''

  const model = opts.model ?? null
  const gateway = opts.gateway ?? undefined

  // Build a prompt that shows the original findings and asks for verification
  const prompt = buildSecondOpinionPrompt(row.workflow_id, originalReport, originalRecs)

  const reviewId = randomUUID()
  repo.create({
    id: reviewId,
    workflow_id: row.workflow_id,
    model,
    mode: 'second_opinion',
    scope: row.scope,
    status: 'running',
    member_count: row.member_count,
  })

  try {
    const result = await workflowAiReview.reviewWorkflow(row.workflow_id, {
      model,
      mode: 'critique',
      scope: row.scope,
      gateway,
      _promptOverride: prompt,
    })

    const report = generateReport({
      ...result,
      workflow_title: result.workflow_title + ' (Second Opinion)',
    })
    repo.updateFields(reviewId, {
      status: 'completed',
      source: result.source,
      raw_text: result.raw_text,
      recommendations: JSON.stringify(result.recommendations ?? []),
      report_markdown: report,
      member_count: result.member_count ?? 0,
      usage: result.usage ? JSON.stringify(result.usage) : null,
      completed_at: new Date().toISOString(),
    })

    return { ...result, review_id: reviewId, report_markdown: report }
  } catch (err) {
    repo.updateFields(reviewId, {
      status: 'failed',
      error_message: err.message ?? 'Unknown error',
      completed_at: new Date().toISOString(),
    })
    throw err
  }
}

function buildSecondOpinionPrompt(workflowId, originalReport, originalRecs) {
  const lines = []
  lines.push('# Second Opinion Review Request')
  lines.push('')
  lines.push('A previous reviewer analysed this workflow and produced the findings below.')
  lines.push('Your job is to **verify, challenge, or refine** these findings:')
  lines.push('- Are the identified issues real or false positives?')
  lines.push('- Are there issues the first reviewer missed?')
  lines.push('- Are the proposed changes appropriate, or would they introduce new problems?')
  lines.push('- Are any recommendations too aggressive or too conservative?')
  lines.push('')
  lines.push('## Previous Review Report')
  lines.push(originalReport)
  lines.push('')
  lines.push(`## Previous Recommendations (${originalRecs.length} total)`)
  for (const rec of originalRecs) {
    lines.push(`- **[${rec.kind}]** ${rec.title}`)
    if (rec.target_definition_key) lines.push(`  Target: ${rec.target_definition_key}`)
    if (rec.description) lines.push(`  ${rec.description.slice(0, 200)}`)
  }
  lines.push('')
  lines.push('Review the full workflow content below and provide your independent assessment.')
  lines.push('Use the same output format (recommendations JSON in <recommendations> tags).')
  lines.push('Include a "kind": "note" recommendation for each original finding you agree with, disagree with, or want to refine.')
  return lines.join('\n')
}

// ─── workflow apply ──────────────────────────────────────────────────────

/**
 * Generate proposed changes for accepted recommendations. For each
 * affected definition, runs the existing per-definition apply LLM call
 * that produces edited content, then computes a line-level diff.
 *
 * Returns an array of per-definition change proposals — original vs
 * edited content with diff lines — that the UI can render as a coloured
 * diff viewer for approval.
 *
 * Does NOT persist drafts. The caller must approve each change and then
 * call the existing draft creation endpoint to persist.
 */
export async function generateChanges(reviewId, acceptedIds, opts = {}) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  // Mark as generating so the UI can detect in-progress state after refresh
  repo.updateFields(reviewId, { status: 'generating' })

  const allRecs = safeParse(row.recommendations) ?? []
  const verdicts = safeParse(row.verdicts_json) ?? []
  const verdictMap = new Map(verdicts.map((v) => [v.recommendation_id, v]))

  // Merge refinement text into accepted recommendations so the apply
  // LLM gets the corrected guidance, not just the original.
  const accepted = allRecs
    .filter((r) => acceptedIds.includes(r.id))
    .map((r) => {
      const verdict = verdictMap.get(r.id)
      if (verdict?.verdict === 'needs_refinement' && verdict.refinement) {
        return {
          ...r,
          description: `${r.description}\n\n[VERIFICATION REFINEMENT]: ${verdict.refinement}`,
        }
      }
      return r
    })
  if (accepted.length === 0) {
    throw Object.assign(new Error('No accepted recommendations to apply'), { code: 'NO_RECOMMENDATIONS' })
  }

  // Group by target definition
  const byDef = new Map()
  for (const rec of accepted) {
    const defId = rec.target_definition_id
    if (!defId) continue
    if (!byDef.has(defId)) byDef.set(defId, [])
    byDef.get(defId).push(rec)
  }

  const gateway = opts.gateway ?? undefined
  const model = opts.model ?? row.model ?? null
  const onProgress = opts.onProgress ?? (() => {})
  const results = []
  const totalDefs = byDef.size
  let processed = 0

  for (const [defId, recs] of byDef) {
    const def = defRepo.findById(defId)
    if (!def) continue
    const ver = def.current_version_id ? defRepo.findVersionById(def.current_version_id) : null
    if (!ver) continue

    onProgress({
      status: 'processing',
      definition_key: def.key,
      definition_title: def.title,
      current: processed + 1,
      total: totalDefs,
    })

    try {
      // Preview only — NO draft created yet. Drafts are created in approveChanges.
      // Pass onChunk so the apply LLM call uses sendAndStream (keeps proxy alive)
      const applyResult = await aiReviewService.runApplyPreview(defId, {
        recommendations: recs,
        original_content: ver.content_body,
        model,
        gateway,
        onChunk: (chunk) => { try { onProgress({ status: 'streaming', definition_key: def.key, chunk, current: processed + 1, total: totalDefs }) } catch { /* swallow */ } },
      })

      const original = ver.content_body ?? ''
      const edited = applyResult.editedContent ?? ''
      const diff = computeLineDiff(original, edited)

      results.push({
        definition_id: defId,
        definition_key: def.key,
        definition_title: def.title,
        version_id: ver.id,
        version_number: ver.version_number,
        recommendation_count: recs.length,
        original,
        edited,
        diff,
        usage: applyResult.usage ?? null,
      })
      onProgress({ status: 'completed', definition_key: def.key, current: ++processed, total: totalDefs })
    } catch (err) {
      results.push({
        definition_id: defId,
        definition_key: def.key,
        definition_title: def.title,
        version_id: ver.id,
        version_number: ver.version_number,
        recommendation_count: recs.length,
        original: ver.content_body ?? '',
        edited: null,
        diff: null,
        error: err.message ?? 'Apply failed',
        usage: null,
      })
      onProgress({ status: 'failed', definition_key: def.key, error: err.message, current: ++processed, total: totalDefs })
    }
  }

  const envelope = {
    review_id: reviewId,
    workflow_id: row.workflow_id,
    changes: results,
    total_definitions: results.length,
    succeeded: results.filter((r) => r.edited != null).length,
    failed: results.filter((r) => r.edited == null).length,
  }

  // Persist the changes alongside the review so they survive navigation
  repo.updateFields(reviewId, {
    changes_json: JSON.stringify(envelope),
    status: 'completed',
  })

  return envelope
}

/**
 * Approve specific definitions from a generate-changes result.
 * Creates a draft version for each approved definition using the
 * previously generated edited content.
 */
export function approveChanges(reviewId, approvedDefinitionIds) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  const changes = safeParse(row.changes_json)
  if (!changes?.changes) {
    throw Object.assign(new Error('No generated changes to approve — run Generate Changes first'), { code: 'NO_CHANGES' })
  }

  const results = []
  for (const defId of approvedDefinitionIds) {
    const change = changes.changes.find((c) => c.definition_id === defId)
    if (!change || !change.edited) continue

    try {
      const draft = versionService.createDraft(defId, {
        content_body: change.edited,
        metadata: { source: 'ai_review', review_id: reviewId },
        change_summary: `AI review — ${change.recommendation_count} recommendation(s) applied`,
        created_by: 'ai-review',
      })
      results.push({ definition_id: defId, definition_key: change.definition_key, draft_id: draft.id, status: 'created' })
    } catch (err) {
      results.push({ definition_id: defId, definition_key: change.definition_key, error: err.message, status: 'failed' })
    }
  }

  return { review_id: reviewId, approved: results }
}

/**
 * Simple line-level diff. Returns an array of { kind, line } where
 * kind is 'unchanged', 'added', or 'removed'. Good enough for a
 * coloured diff viewer — not a real Myers diff but sufficient for
 * the review flow.
 */
function computeLineDiff(original, edited) {
  const origLines = (original ?? '').split('\n')
  const editLines = (edited ?? '').split('\n')
  const diff = []
  const maxLen = Math.max(origLines.length, editLines.length)

  // LCS-based approach is overkill here — use a simple forward scan
  // that matches identical lines and marks mismatches. For review
  // purposes this produces readable output.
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

// ─── shape mappers ───────────────────────────────────────────────────────

function safeParse(json) {
  if (!json) return null
  try { return JSON.parse(json) } catch { return null }
}

function toSummary(row) {
  const recs = safeParse(row.recommendations) ?? []
  return {
    id: row.id,
    workflow_id: row.workflow_id,
    model: row.model,
    mode: row.mode,
    scope: row.scope,
    status: row.status,
    source: row.source,
    recommendation_count: recs.length,
    member_count: row.member_count,
    has_changes: !!row.changes_json,
    error_message: row.error_message,
    created_at: row.created_at,
    completed_at: row.completed_at,
  }
}

function toDetail(row) {
  return {
    id: row.id,
    workflow_id: row.workflow_id,
    model: row.model,
    mode: row.mode,
    scope: row.scope,
    status: row.status,
    source: row.source,
    raw_text: row.raw_text,
    recommendations: safeParse(row.recommendations) ?? [],
    report_markdown: row.report_markdown,
    member_count: row.member_count,
    evidence_summary: safeParse(row.evidence_summary),
    usage: safeParse(row.usage),
    error_message: row.error_message,
    changes: safeParse(row.changes_json),
    verdicts: safeParse(row.verdicts_json),
    verify_changes: safeParse(row.verify_changes_json),
    progress_text: row.progress_text ?? null,
    created_at: row.created_at,
    completed_at: row.completed_at,
  }
}
