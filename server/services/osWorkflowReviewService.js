/**
 * @module osWorkflowReviewService
 * Manages the lifecycle of persisted workflow reviews. Wraps
 * osAiReviewService.reviewWorkflow(Stream) with DB persistence so
 * the AI Review tab can show history across sessions.
 *
 * Pass 3.3 of the visual-parity sweep.
 */
import { randomUUID } from 'node:crypto'
import * as repo from '../repos/osWorkflowReviewRepo.js'
import * as aiReviewService from './osAiReviewService.js'
import { NotFoundError } from '../utils/errors.js'
import { findWorkflowById } from './osWorkflowRegistry.js'

/**
 * Generate a human-readable markdown report from the parsed recommendations.
 */
function generateReport(result) {
  const lines = []
  lines.push(`# Workflow Review Report`)
  lines.push(`**${result.workflow_title}** — ${result.mode} review`)
  lines.push(`*Generated ${new Date(result.generated_at).toLocaleString()}*`)
  if (result.model) lines.push(`*Model: ${result.model}*`)
  lines.push('')

  const recs = result.recommendations ?? []
  if (recs.length === 0) {
    lines.push('## Summary')
    lines.push('No issues found. The workflow looks healthy.')
    if (result.notice) lines.push(`\n> ${result.notice}`)
    return lines.join('\n')
  }

  // Group by target
  const groups = new Map()
  for (const r of recs) {
    const key = r.target_definition_key ?? r.target_definition_id ?? 'unattributed'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  }

  // Executive summary
  const kindCounts = {}
  for (const r of recs) kindCounts[r.kind] = (kindCounts[r.kind] ?? 0) + 1
  lines.push('## Executive Summary')
  lines.push(`Found **${recs.length}** issue${recs.length !== 1 ? 's' : ''}` +
    ` across **${groups.size}** definition${groups.size !== 1 ? 's' : ''}:`)
  for (const [kind, count] of Object.entries(kindCounts)) {
    lines.push(`- ${count} ${kind.replace('_', ' ')}${count !== 1 ? 's' : ''}`)
  }
  lines.push('')

  // Per-member findings
  lines.push('## Findings')
  lines.push('')
  let idx = 1
  for (const [key, groupRecs] of groups) {
    lines.push(`### ${key} (${groupRecs.length} issue${groupRecs.length !== 1 ? 's' : ''})`)
    lines.push('')
    for (const r of groupRecs) {
      lines.push(`${idx}. **[${r.kind.replace('_', ' ')}]** ${r.title}`)
      if (r.description) lines.push(`   ${r.description}`)
      lines.push('')
      idx++
    }
  }

  // Next steps
  lines.push('## Suggested Next Steps')
  lines.push('1. Review each finding above')
  lines.push('2. Approve or dismiss individual recommendations')
  lines.push('3. For approved changes, review the proposed diffs')
  lines.push('4. Optionally, run a second-opinion review with a different model')
  return lines.join('\n')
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
    const result = await aiReviewService.reviewWorkflowStream(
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
    const result = await aiReviewService.reviewWorkflow(workflowId, opts)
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
    created_at: row.created_at,
    completed_at: row.completed_at,
  }
}
