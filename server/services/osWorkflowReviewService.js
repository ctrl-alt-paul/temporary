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
import * as workflowAiReview from './osWorkflowAiReview.js'
import * as changeService from './osWorkflowChangeService.js'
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

/** Create a review record (used by CLI review dispatch). */
export function createReviewRecord(workflowId, opts = {}) {
  if (!findWorkflowById(workflowId)) throw new NotFoundError('workflow', workflowId)
  const reviewId = randomUUID()
  repo.create({
    id: reviewId,
    workflow_id: workflowId,
    model: opts.model ?? null,
    mode: opts.mode ?? 'default',
    scope: opts.scope ?? 'none',
    status: 'pending',
    source: opts.engine ?? 'cli',
    member_count: 0,
  })
  return reviewId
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
      session_key: result.session_key ?? null,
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

// ─── generate + verify + approve (3-step architecture) ──────────────────

/**
 * Generate ALL changes in a single LLM call. The agent sees every
 * workflow member file + all accepted recommendations + any feedback
 * from a previous failed verification. Returns diffs for all edited files.
 */
export async function generateChanges(reviewId, acceptedIds, opts = {}) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  repo.updateFields(reviewId, { status: 'generating', progress_text: 'Generating changes…' })

  const allRecs = safeParse(row.recommendations) ?? []
  const accepted = allRecs.filter((r) => acceptedIds.includes(r.id))
  if (accepted.length === 0) {
    throw Object.assign(new Error('No accepted recommendations to apply'), { code: 'NO_RECOMMENDATIONS' })
  }

  const feedback = safeParse(row.feedback_json)
  const model = opts.model ?? row.model ?? null
  const iteration = (row.iteration ?? 0) + 1

  const result = await changeService.generateAllChanges(row.workflow_id, accepted, {
    model,
    feedback: feedback ?? undefined,
  })

  const envelope = {
    review_id: reviewId,
    workflow_id: row.workflow_id,
    changes: result.changes,
    total_definitions: result.total_definitions,
    succeeded: result.changes.filter((r) => r.edited != null).length,
    failed: result.changes.filter((r) => r.edited == null).length,
    iteration,
  }

  repo.updateFields(reviewId, {
    changes_json: JSON.stringify(envelope),
    status: 'completed',
    progress_text: null,
    iteration,
    feedback_json: null, // clear feedback after regenerating
  })

  return envelope
}

/**
 * Verify proposed changes with full workflow context. ALL files (original
 * + changed + unchanged) in a single LLM call. If issues found, stores
 * feedback for the regenerate loop.
 */
export async function verifyChanges(reviewId, opts = {}) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  const changes = safeParse(row.changes_json)
  if (!changes?.changes?.length) {
    throw Object.assign(new Error('No changes to verify'), { code: 'NO_CHANGES' })
  }

  repo.updateFields(reviewId, { progress_text: 'Verifying proposed changes…' })

  const model = opts.model ?? row.model ?? null
  const result = await changeService.verifyAllChanges(row.workflow_id, changes.changes, { model })

  // If any issues, store them as feedback for the regenerate loop
  if (!result.all_pass) {
    const feedback = {
      file_issues: result.files.filter((f) => f.verdict === 'has_issues').map((f) => ({
        definition_key: f.definition_key,
        issues: f.issues,
      })),
      cross_file_issues: result.cross_file?.issues ?? [],
    }
    repo.updateFields(reviewId, {
      verify_changes_json: JSON.stringify(result),
      feedback_json: JSON.stringify(feedback),
      progress_text: null,
    })
  } else {
    repo.updateFields(reviewId, {
      verify_changes_json: JSON.stringify(result),
      feedback_json: null, // clear feedback — all clean
      progress_text: null,
    })
  }

  return result
}

/**
 * Apply ALL changes from a verified review. Creates a draft version for
 * every changed file. All-or-nothing: only runs if verification passed.
 */
export function approveChanges(reviewId) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  const verifyResult = safeParse(row.verify_changes_json)
  if (!verifyResult?.all_pass) {
    throw Object.assign(new Error('Cannot approve — verification has not passed. Run verification first.'), { code: 'NOT_VERIFIED' })
  }

  const changes = safeParse(row.changes_json)
  if (!changes?.changes) {
    throw Object.assign(new Error('No changes to approve'), { code: 'NO_CHANGES' })
  }

  const results = []
  for (const change of changes.changes) {
    if (!change.edited || !change.definition_id) continue
    try {
      const draft = versionService.createDraft(change.definition_id, {
        content_body: change.edited,
        metadata: { source: 'ai_review', review_id: reviewId, iteration: changes.iteration },
        change_summary: `AI review — applied recommendations`,
        created_by: 'ai-review',
      })
      results.push({ definition_id: change.definition_id, definition_key: change.definition_key, draft_id: draft.id, status: 'created' })
    } catch (err) {
      results.push({ definition_id: change.definition_id, definition_key: change.definition_key, error: err.message, status: 'failed' })
    }
  }

  return { review_id: reviewId, approved: results }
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
    session_key: row.session_key ?? null,
    created_at: row.created_at,
    completed_at: row.completed_at,
  }
}
