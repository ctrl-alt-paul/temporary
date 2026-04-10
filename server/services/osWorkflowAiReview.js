/**
 * @module osWorkflowAiReview
 * AI review for workflows — extracted from osAiReviewService to keep
 * each module under the 700-line cap.
 *
 * Exports:
 *   reviewWorkflow        — sync workflow review (test-friendly)
 *   reviewWorkflowStream  — streaming variant (backs the SSE route)
 *   createDraftFromReview  — legacy sync draft creation from AI review
 *   parseWorkflowRecommendations — parse + validate workflow recs
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as defService from './osDefinitionService.js'
import * as gatewayClient from './gatewayHttpClient.js'
import * as resultService from './osValidationResultService.js'
import * as versionService from './osVersionService.js'
import {
  getReviewSystemPrompt,
  parseRecommendations,
  VALID_RECOMMENDATION_KINDS,
  RECOMMENDATION_LIMIT,
  REVIEW_MAX_TOKENS,
  RAW_TEXT_TRUNCATE,
} from './osAiReviewService.js'

// ─── public sync API (workflow review) ───────────────────────────────────

/**
 * Run an AI review across an entire workflow. Loads every member
 * definition's published content + the workflow's aggregate validation
 * health, then asks the model to identify cross-cutting issues. Each
 * recommendation carries a target_definition_id pointing at the
 * specific member it applies to.
 *
 * @param {string} workflowId
 * @param {object} [opts]
 * @param {string} [opts.model]
 * @param {'default'|'critique'|'tighten'} [opts.mode='default']
 * @param {object} [opts.gateway]      injectable client (tests use this)
 * @param {object} [opts.workflowQuery] injectable workflow query service
 *                                      so the test path doesn't need a
 *                                      real workflow registry hit
 */
export async function reviewWorkflow(workflowId, opts = {}) {
  const ctx = await prepareWorkflowReviewContext(workflowId, opts)
  if (ctx.fallback) return ctx.fallback

  const runId = Math.random().toString(36).slice(2, 10)
  const sessionKey = `agent:review:workflow-${workflowId}:run-${runId}`
  let llmResult
  try {
    llmResult = await ctx.gateway.chatCompletion(
      sessionKey,
      [
        { role: 'system', content: getReviewSystemPrompt() },
        { role: 'user', content: ctx.prompt },
      ],
      { model: ctx.model, maxTokens: REVIEW_MAX_TOKENS },
    )
  } catch (err) {
    return workflowStubResult({ ...ctx, notice: `AI review unavailable: ${(err && err.message) || 'unknown error'}` })
  }
  if (llmResult?.error || !llmResult?.text) {
    return workflowStubResult({ ...ctx, notice: `AI review unavailable: ${llmResult?.error || 'empty response'}` })
  }
  return { ...finaliseWorkflowReviewResult(ctx, llmResult.text, llmResult.usage ?? null), session_key: sessionKey }
}

/**
 * Streaming variant. Emits chunk callbacks during the LLM call and
 * returns the final envelope on completion.
 */
export async function reviewWorkflowStream(workflowId, opts, onChunk) {
  const ctx = await prepareWorkflowReviewContext(workflowId, opts)
  if (ctx.fallback) return ctx.fallback

  const runId = Math.random().toString(36).slice(2, 10)
  const sessionKey = `agent:review:workflow-${workflowId}:run-${runId}`
  const composite = `${getReviewSystemPrompt()}\n\n${ctx.prompt}`
  let streamResult
  try {
    streamResult = await ctx.gateway.sendAndStream(
      sessionKey,
      composite,
      {
        model: ctx.model,
        onDelta: (chunk) => { try { onChunk?.(chunk) } catch { /* swallow */ } },
      },
    )
  } catch (err) {
    return workflowStubResult({ ...ctx, notice: `AI review unavailable: ${(err && err.message) || 'unknown error'}` })
  }
  if (streamResult?.error || !streamResult?.text) {
    return workflowStubResult({ ...ctx, notice: `AI review unavailable: ${streamResult?.error || 'empty response'}` })
  }
  return { ...finaliseWorkflowReviewResult(ctx, streamResult.text, streamResult.usage ?? null), session_key: sessionKey }
}

/**
 * Backwards-compatible: create a draft from approved AI suggestions
 * without re-running the model. The first-cut Phase 4.4 path; preserved
 * so existing tests and the non-streaming sync route still work. Stores
 * the supplied content_body verbatim and records source='ai_review' in
 * metadata along with the applied_recommendation_ids.
 *
 * Callers wanting the model to actually edit the content should use
 * applyRecommendations / applyRecommendationsStream instead.
 */
export function createDraftFromReview(definitionId, input = {}) {
  defService.getDefinition(definitionId)
  const metadata = {
    source: 'ai_review',
    applied_recommendation_ids: input.applied_recommendation_ids ?? [],
  }
  return versionService.createDraft(definitionId, {
    content_body: input.content_body,
    metadata,
    change_summary: input.change_summary ?? 'created from AI review',
    created_by: input.created_by ?? null,
  })
}

// ─── workflow review helpers ──────────────────────────────────────────────

async function prepareWorkflowReviewContext(workflowId, opts = {}) {
  // Lazy import to break the circular module reference between
  // osAiReviewService and osWorkflowQueryService.
  const workflowQuery = opts.workflowQuery ?? (await import('./osWorkflowQueryService.js'))
  const model = opts.model ?? null
  const mode = opts.mode ?? 'default'
  const scope = opts.scope ?? 'recent'
  const gateway = opts.gateway ?? gatewayClient

  let workflow
  try {
    workflow = workflowQuery.getWorkflowDetail(workflowId).workflow
  } catch (err) {
    throw err // NotFoundError bubbles to the route handler
  }

  // Filter to members that have a real definition (drop missing rows).
  const realMembers = workflow.members.filter((m) => !m.missing && m.definition_id)
  if (realMembers.length === 0) {
    return {
      fallback: workflowStubResult({
        workflowId, workflow, model, mode,
        notice: 'Workflow has no seeded members to review yet.',
      }),
    }
  }

  // Load each member's current published version content + a small slice
  // of evidence so the prompt can be grounded.
  const memberContext = realMembers.map((m) => {
    const def = defRepo.findById(m.definition_id)
    const ver = def?.current_version_id ? defRepo.findVersionById(def.current_version_id) : null
    return {
      definition_id: m.definition_id,
      key: m.key,
      title: m.title,
      type: m.type,
      role: m.role,
      content_body: ver?.content_body ?? '',
      content_format: ver?.content_format ?? 'text',
      version_number: ver?.version_number ?? null,
    }
  })

  const aggregatedEvidence = scope === 'none' ? null : aggregateWorkflowEvidence(realMembers)
  let prompt = buildWorkflowReviewPrompt(workflow, memberContext, mode, aggregatedEvidence)
  // _promptOverride prepends extra context (used by second-opinion reviews)
  if (opts._promptOverride) {
    prompt = opts._promptOverride + '\n\n---\n\n' + prompt
  }
  return {
    workflow,
    workflowId,
    model,
    mode,
    gateway,
    prompt,
    member_context: memberContext,
    evidence: aggregatedEvidence,
  }
}

function buildWorkflowReviewPrompt(workflow, members, mode, evidence) {
  const lines = []
  lines.push(`# Workflow Review Request — mode: ${mode}`)
  lines.push('')
  lines.push(`You are reviewing the **${workflow.title}** workflow.`)
  lines.push(`${workflow.description}`)
  lines.push('')
  lines.push(
    `This workflow groups ${members.length} related definitions that work together at runtime. ` +
    `Your job: identify cross-cutting issues — contradictions between members, gaps where one ` +
    `member promises something another should enforce, redundant instructions, or missing ` +
    `coordination. Each recommendation MUST target a specific member using its definition_id.`,
  )
  lines.push('')

  // ── Prominent ID lookup table so the LLM can reliably attribute findings ──
  lines.push('## Member lookup table (use these IDs in target_definition_id)')
  lines.push('')
  lines.push('| # | definition_id | key | role | type |')
  lines.push('|---|--------------|-----|------|------|')
  members.forEach((m, i) => {
    lines.push(`| ${i + 1} | ${m.definition_id} | ${m.key} | ${m.role} | ${m.type} |`)
  })
  lines.push('')

  if (evidence) {
    lines.push('## Observed runtime evidence (across the workflow)')
    lines.push(
      `- ${evidence.total_results} validation result(s) recorded across ${evidence.member_count_with_evidence} member(s): ` +
      `${evidence.passed} passed / ${evidence.failed} failed / ${evidence.partial} partial / ${evidence.not_evaluable} not_evaluable` +
      (evidence.pass_rate != null ? ` (pass rate ${(evidence.pass_rate * 100).toFixed(0)}%)` : ''),
    )
    if (evidence.classification_summary) {
      lines.push(`- Drift breakdown: ${evidence.classification_summary}`)
    }
    lines.push('')
  }

  lines.push('## Workflow members — full content')
  lines.push('')
  members.forEach((m, i) => {
    lines.push(`### Member ${i + 1}: ${m.key}`)
    lines.push(`- **definition_id**: \`${m.definition_id}\``)
    lines.push(`- **role**: ${m.role} · **type**: ${m.type} · **title**: ${m.title}`)
    if (m.version_number != null) lines.push(`- **version**: v${m.version_number}`)
    lines.push('')
    lines.push('```')
    lines.push(m.content_body || '(no content)')
    lines.push('```')
    lines.push('')
  })

  lines.push('## CRITICAL: Output format')
  lines.push('')
  lines.push(
    'Wrap your entire JSON response in `<recommendations>...</recommendations>` tags.',
  )
  lines.push('The JSON inside must be: `{ "recommendations": [ ... ] }`')
  lines.push('')
  lines.push('Each recommendation object:')
  lines.push('```json')
  lines.push('{')
  lines.push('  "id": "r1",')
  lines.push(`  "target_definition_id": "<MUST be one of the definition_id values from the lookup table above>",`)
  lines.push('  "kind": "note|edit_content|add_section|remove_section|rewrite",')
  lines.push('  "title": "Short title",')
  lines.push('  "description": "Detailed explanation of the issue and suggested fix"')
  lines.push('}')
  lines.push('```')
  lines.push('')
  lines.push(`**MANDATORY**: Every recommendation MUST have a valid target_definition_id ` +
    `from the lookup table. Do NOT leave it null or use an ID not in the table. ` +
    `If a finding spans multiple members, create separate recommendations for each.`)
  lines.push(`Up to ${RECOMMENDATION_LIMIT} recommendations. Return empty array \`{"recommendations":[]}\` if healthy.`)
  return lines.join('\n')
}

function aggregateWorkflowEvidence(realMembers) {
  // Aggregate validation results across all members. Best-effort —
  // returns null if anything fails so the review still runs.
  try {
    const allCounts = { passed: 0, failed: 0, partial: 0, not_evaluable: 0 }
    const classificationCounts = {}
    let totalResults = 0
    let memberCountWithEvidence = 0

    for (const m of realMembers) {
      const summary = resultService.getStatusBreakdown(m.definition_id)
      if (summary.total === 0) continue
      memberCountWithEvidence++
      totalResults += summary.total
      allCounts.passed += summary.counts.passed
      allCounts.failed += summary.counts.failed
      allCounts.partial += summary.counts.partial
      allCounts.not_evaluable += summary.counts.not_evaluable

      const cls = resultService.getClassificationBreakdown(m.definition_id)
      for (const [k, v] of Object.entries(cls.counts)) {
        classificationCounts[k] = (classificationCounts[k] ?? 0) + v
      }
    }

    if (totalResults === 0) return null

    const classificationSummary = Object.entries(classificationCounts)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ') || null

    return {
      total_results: totalResults,
      member_count_with_evidence: memberCountWithEvidence,
      passed: allCounts.passed,
      failed: allCounts.failed,
      partial: allCounts.partial,
      not_evaluable: allCounts.not_evaluable,
      pass_rate: totalResults > 0 ? allCounts.passed / totalResults : null,
      classification_summary: classificationSummary,
    }
  } catch {
    return null
  }
}

function finaliseWorkflowReviewResult(ctx, rawText, usage) {
  const parsed = parseWorkflowRecommendations(rawText, ctx.member_context)
  const recommendations = parsed ?? []

  let notice = null
  if (parsed === null) {
    notice = 'Model returned text but no parseable recommendations envelope. Raw response below.'
  } else if (recommendations.length === 0) {
    notice = 'Model returned no recommendations.'
  }

  return {
    workflow_id: ctx.workflowId,
    workflow_title: ctx.workflow.title,
    model: ctx.model,
    mode: ctx.mode,
    source: 'llm',
    generated_at: new Date().toISOString(),
    recommendations,
    raw_text: parsed === null ? rawText.slice(0, RAW_TEXT_TRUNCATE) : null,
    usage,
    notice,
    evidence_summary: ctx.evidence
      ? { total_results: ctx.evidence.total_results, member_count_with_evidence: ctx.evidence.member_count_with_evidence }
      : null,
    member_count: ctx.member_context.length,
  }
}

/**
 * Variant of parseRecommendations that also extracts target_definition_id
 * from each recommendation. The id must match one of the workflow's
 * member definition_ids — recommendations targeting unknown ids are
 * dropped (model hallucination guard).
 */
export function parseWorkflowRecommendations(text, members) {
  const baseRecs = parseRecommendations(text)
  if (baseRecs === null) return null
  const validIds = new Set(members.map((m) => m.definition_id))
  const keyToId = new Map(members.map((m) => [m.key, m.definition_id]))

  // We need to re-parse to get the target_definition_id field which
  // parseRecommendations doesn't carry through. Walk the same envelope-
  // detection path.
  const candidates = []
  const taggedClosed = text.match(/<recommendations>([\s\S]*?)<\/recommendations>/i)
  if (taggedClosed) candidates.push(taggedClosed[1])
  const taggedOpen = text.match(/<recommendations>([\s\S]*)$/i)
  if (taggedOpen) candidates.push(taggedOpen[1])
  const braceStart = text.indexOf('{')
  const braceEnd = text.lastIndexOf('}')
  if (braceStart !== -1 && braceEnd > braceStart) candidates.push(text.slice(braceStart, braceEnd + 1))
  const arrStart = text.indexOf('[')
  const arrEnd = text.lastIndexOf(']')
  if (arrStart !== -1 && arrEnd > arrStart) candidates.push(text.slice(arrStart, arrEnd + 1))

  let recList = null
  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    let parsed
    try { parsed = JSON.parse(trimmed) } catch { continue }
    if (Array.isArray(parsed)) { recList = parsed; break }
    if (parsed && Array.isArray(parsed.recommendations)) { recList = parsed.recommendations; break }
  }
  if (!recList) return baseRecs.map((r) => ({ ...r, target_definition_id: null, target_definition_key: null }))

  const out = []
  recList.slice(0, RECOMMENDATION_LIMIT).forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return
    let targetId = typeof raw.target_definition_id === 'string' ? raw.target_definition_id : null
    let targetKey = null
    // Accept models that send the key instead of the id
    if (!targetId && typeof raw.target_definition_key === 'string') {
      const mapped = keyToId.get(raw.target_definition_key)
      if (mapped) {
        targetId = mapped
        targetKey = raw.target_definition_key
      }
    }
    // Fallback: scan the target, title, and description for known IDs or keys
    if (!targetId) {
      const prose = [raw.target, raw.title, raw.description].filter(Boolean).join(' ')
      for (const [key, defId] of keyToId) {
        if (prose.includes(key)) { targetId = defId; targetKey = key; break }
      }
      if (!targetId) {
        for (const id of validIds) {
          // Match full UUIDs or the first 8-char prefix (LLMs often abbreviate)
          if (prose.includes(id) || prose.includes(id.slice(0, 8))) {
            targetId = id
            const member = members.find((m) => m.definition_id === id)
            targetKey = member?.key ?? null
            break
          }
        }
      }
    }
    if (targetId && validIds.has(targetId)) {
      const member = members.find((m) => m.definition_id === targetId)
      targetKey = member?.key ?? targetKey
    } else if (targetId && !validIds.has(targetId)) {
      // Unknown id — drop the recommendation (hallucination guard)
      return
    }

    const kind = VALID_RECOMMENDATION_KINDS.includes(raw.kind) ? raw.kind : 'note'
    const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `r${i + 1}`
    const title = typeof raw.title === 'string' ? raw.title.slice(0, 200) : ''
    const description = typeof raw.description === 'string' ? raw.description : ''
    const target = typeof raw.target === 'string' ? raw.target : null
    if (!title && !description) return
    out.push({
      id,
      kind,
      title,
      description,
      target,
      target_definition_id: targetId,
      target_definition_key: targetKey,
    })
  })
  return out
}

function workflowStubResult({ workflowId, workflow, model, mode, notice }) {
  return {
    workflow_id: workflowId,
    workflow_title: workflow?.title ?? null,
    model,
    mode,
    source: 'stub',
    generated_at: new Date().toISOString(),
    recommendations: [],
    raw_text: null,
    usage: null,
    notice: notice ?? 'AI review is unavailable; returning the empty stub envelope.',
    evidence_summary: null,
    member_count: 0,
  }
}
