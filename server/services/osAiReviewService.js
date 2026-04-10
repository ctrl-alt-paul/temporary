/**
 * @module osAiReviewService
 * AI review and AI apply for managed OS definitions.
 *
 * Phase 4.4 first cut shipped a sync review path; the Phase 4.4 hardening
 * pass adds:
 *   #1 — parser distinguishes "no envelope found" (null) from "envelope
 *        found but empty" ([]) so callers can surface the right notice
 *        and the raw model text when parsing fails.
 *   #2 — real evidence injection: recent attempts + validation summary
 *        for the target definition are loaded and formatted into the
 *        review prompt so the model can ground its recommendations in
 *        observed runtime behaviour. Scope hint controls how much.
 *   #3 — real apply: applyRecommendations runs a SECOND LLM call asking
 *        the model to apply the accepted recommendations to the original
 *        content_body and return the edited body, then creates a draft
 *        with the result. The previous flow stored the original content
 *        verbatim, so the diff was always empty — that's now fixed.
 *   #4 — streaming variants: reviewDefinitionStream and
 *        applyRecommendationsStream emit chunks via a callback so the
 *        SSE routes can pipe progress to the frontend.
 *
 * The original sync entry points (reviewDefinition, createDraftFromReview)
 * remain for tests and non-streaming clients; they delegate to the same
 * helpers internally.
 */
import * as defService from './osDefinitionService.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as versionService from './osVersionService.js'
import * as gatewayClient from './gatewayHttpClient.js'
import * as evidenceQuery from './osEvidenceQueryService.js'
import * as resultService from './osValidationResultService.js'
import {
  AI_REVIEW_SYSTEM_KEY,
  AI_APPLY_SYSTEM_KEY,
  AI_REVIEW_SYSTEM_PROMPT_DEFAULT,
  AI_APPLY_SYSTEM_PROMPT_DEFAULT,
} from './osImportAiPrompts.js'

const VALID_RECOMMENDATION_KINDS = ['edit_content', 'add_section', 'remove_section', 'note', 'rewrite']
const RECOMMENDATION_LIMIT = 12
const REVIEW_MAX_TOKENS = 4096
const APPLY_MAX_TOKENS = 8192
const RAW_TEXT_TRUNCATE = 2000
const RECENT_ATTEMPTS_FOR_EVIDENCE = 5

// ─── public sync API (review) ──────────────────────────────────────────────

/**
 * Run an AI review against a definition's current published content.
 * Synchronous variant (test-friendly).
 *
 * @param {string} definitionId
 * @param {object} [opts]
 * @param {string} [opts.model]
 * @param {'default'|'critique'|'tighten'} [opts.mode='default']
 * @param {'recent'|'all'|'specific'} [opts.scope='recent']
 * @param {object} [opts.gateway] injectable client
 */
export async function reviewDefinition(definitionId, opts = {}) {
  const ctx = await prepareReviewContext(definitionId, opts)
  if (ctx.fallback) return ctx.fallback

  const sessionKey = `os-ai-review:${ctx.definition.id}:${Date.now()}`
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
    return stubResult({
      ...ctx,
      notice: `AI review unavailable: ${(err && err.message) || 'unknown error'}`,
    })
  }
  if (llmResult?.error || !llmResult?.text) {
    return stubResult({
      ...ctx,
      notice: `AI review unavailable: ${llmResult?.error || 'empty response'}`,
    })
  }
  return finaliseReviewResult(ctx, llmResult.text, llmResult.usage ?? null)
}

/**
 * Streaming variant of reviewDefinition. Emits 'chunk' callbacks during
 * the LLM call and a final 'done' callback with the parsed envelope.
 * Backs the SSE route POST /api/os/definitions/:id/ai-review-stream.
 *
 * @param {string} definitionId
 * @param {object} opts (same as reviewDefinition + onChunk callback)
 * @param {(chunk: string) => void} onChunk
 * @returns {Promise<object>} the final envelope (same shape as reviewDefinition)
 */
export async function reviewDefinitionStream(definitionId, opts, onChunk) {
  const ctx = await prepareReviewContext(definitionId, opts)
  if (ctx.fallback) return ctx.fallback

  const sessionKey = `os-ai-review-stream:${ctx.definition.id}:${Date.now()}`
  const compositeMessage = `${getReviewSystemPrompt()}\n\n${ctx.prompt}`
  let streamResult
  try {
    // sendAndStream uses /v1/responses with a hardcoded 8192 max_output_tokens.
    // No maxTokens override is supported; we pass model + onDelta only.
    streamResult = await ctx.gateway.sendAndStream(
      sessionKey,
      compositeMessage,
      {
        model: ctx.model,
        onDelta: (chunk) => { try { onChunk?.(chunk) } catch { /* swallow */ } },
      },
    )
  } catch (err) {
    return stubResult({
      ...ctx,
      notice: `AI review unavailable: ${(err && err.message) || 'unknown error'}`,
    })
  }
  if (streamResult?.error || !streamResult?.text) {
    return stubResult({
      ...ctx,
      notice: `AI review unavailable: ${streamResult?.error || 'empty response'}`,
    })
  }
  return finaliseReviewResult(ctx, streamResult.text, streamResult.usage ?? null)
}

// ─── public sync API (apply) ───────────────────────────────────────────────

/**
 * Apply accepted recommendations to a definition's published content_body
 * via a second LLM call, then create a draft with the resulting edited
 * body. Returns the new draft version.
 *
 * @param {string} definitionId
 * @param {object} input
 * @param {Array<{id:string,title?:string,description?:string,target?:string|null,kind?:string}>} input.recommendations
 * @param {string} [input.original_content]  defaults to current published version body
 * @param {string} [input.model]
 * @param {string} [input.change_summary]
 * @param {string} [input.created_by]
 * @param {object} [input.gateway]
 */
export async function applyRecommendations(definitionId, input = {}) {
  const result = await runApply(definitionId, input)
  return persistAppliedDraft(definitionId, input, result)
}

/**
 * Streaming variant of applyRecommendations. Emits 'chunk' callbacks
 * with the streaming edited content and returns the persisted draft on
 * completion.
 */
export async function applyRecommendationsStream(definitionId, input, onChunk) {
  const result = await runApply(definitionId, { ...input, onChunk })
  return persistAppliedDraft(definitionId, input, result)
}

// ─── workflow review (Piece B2) ───────────────────────────────────────────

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

  const sessionKey = `os-ai-workflow-review:${workflowId}:${Date.now()}`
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
  return finaliseWorkflowReviewResult(ctx, llmResult.text, llmResult.usage ?? null)
}

/**
 * Streaming variant. Emits chunk callbacks during the LLM call and
 * returns the final envelope on completion.
 */
export async function reviewWorkflowStream(workflowId, opts, onChunk) {
  const ctx = await prepareWorkflowReviewContext(workflowId, opts)
  if (ctx.fallback) return ctx.fallback

  const sessionKey = `os-ai-workflow-review-stream:${workflowId}:${Date.now()}`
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
  return finaliseWorkflowReviewResult(ctx, streamResult.text, streamResult.usage ?? null)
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

// ─── shared review helpers ─────────────────────────────────────────────────

async function prepareReviewContext(definitionId, opts = {}) {
  const definition = defService.getDefinition(definitionId)
  const currentVersion = definition.current_version_id
    ? defRepo.findVersionById(definition.current_version_id)
    : null

  const model = opts.model ?? null
  const mode = opts.mode ?? 'default'
  const scope = opts.scope ?? 'recent'
  const gateway = opts.gateway ?? gatewayClient

  if (!currentVersion) {
    return {
      fallback: stubResult({
        definitionId, definition, model, mode, scope,
        notice: 'No published version to review yet.',
      }),
    }
  }

  const evidence = scope === 'none' ? null : loadEvidenceForReview(definitionId, scope)
  const prompt = buildReviewPrompt(definition, currentVersion, mode, evidence)

  return { definition, currentVersion, model, mode, scope, gateway, prompt, evidence }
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

function finaliseReviewResult(ctx, rawText, usage) {
  const parsed = parseRecommendations(rawText)
  const recommendations = parsed ?? []

  let notice = null
  if (parsed === null) {
    notice = 'Model returned text but no parseable recommendations envelope. Raw response below.'
  } else if (recommendations.length === 0) {
    notice = 'Model returned no recommendations.'
  }

  return {
    definition_id: ctx.definition.id,
    definition_key: ctx.definition.key,
    model: ctx.model,
    mode: ctx.mode,
    scope: ctx.scope,
    source: 'llm',
    generated_at: new Date().toISOString(),
    recommendations,
    raw_text: parsed === null ? rawText.slice(0, RAW_TEXT_TRUNCATE) : null,
    usage,
    notice,
    evidence_summary: ctx.evidence?.summary ?? null,
  }
}

// ─── apply helpers ─────────────────────────────────────────────────────────

/**
 * Run the apply LLM call to generate edited content, but do NOT
 * persist a draft. Returns { editedContent, original, usage }.
 * Used by generateChanges for preview-only mode.
 */
export async function runApplyPreview(definitionId, input) {
  return runApply(definitionId, input)
}

async function runApply(definitionId, input) {
  const definition = defService.getDefinition(definitionId)
  const currentVersion = definition.current_version_id
    ? defRepo.findVersionById(definition.current_version_id)
    : null

  if (!currentVersion) {
    const err = new Error(`definition '${definition.key}' has no published version to edit`)
    err.code = 'NO_PUBLISHED_VERSION'
    throw err
  }
  const recs = Array.isArray(input.recommendations) ? input.recommendations : []
  if (recs.length === 0) {
    const err = new Error('apply requires at least one recommendation')
    err.code = 'NO_RECOMMENDATIONS'
    throw err
  }

  const original = input.original_content ?? currentVersion.content_body ?? ''
  const gateway = input.gateway ?? gatewayClient
  const sessionKey = `os-ai-apply:${definition.id}:${Date.now()}`
  const prompt = buildApplyPrompt(definition, currentVersion, original, recs)

  let streamResult
  try {
    const applySystemPrompt = getApplySystemPrompt()
    if (typeof input.onChunk === 'function') {
      streamResult = await gateway.sendAndStream(
        sessionKey,
        `${applySystemPrompt}\n\n${prompt}`,
        {
          model: input.model ?? null,
          onDelta: (chunk) => { try { input.onChunk(chunk) } catch { /* swallow */ } },
        },
      )
    } else {
      streamResult = await gateway.chatCompletion(
        sessionKey,
        [
          { role: 'system', content: applySystemPrompt },
          { role: 'user', content: prompt },
        ],
        { model: input.model ?? null, maxTokens: APPLY_MAX_TOKENS },
      )
    }
  } catch (err) {
    const out = new Error(`AI apply failed: ${(err && err.message) || 'unknown error'}`)
    out.code = 'APPLY_FAILED'
    throw out
  }
  if (streamResult?.error || !streamResult?.text) {
    const out = new Error(`AI apply failed: ${streamResult?.error || 'empty response'}`)
    out.code = 'APPLY_FAILED'
    throw out
  }

  const editedContent = parseAppliedContent(streamResult.text) ?? streamResult.text
  return {
    definition,
    currentVersion,
    original,
    editedContent,
    rawText: streamResult.text,
    usage: streamResult.usage ?? null,
  }
}

function persistAppliedDraft(definitionId, input, result) {
  const acceptedIds = (input.recommendations ?? []).map((r) => r?.id).filter(Boolean)
  const metadata = {
    source: 'ai_review',
    applied_recommendation_ids: acceptedIds,
    apply_method: 'llm_reprompt',
    apply_usage: result.usage,
  }
  const draft = versionService.createDraft(definitionId, {
    content_body: result.editedContent,
    metadata,
    change_summary:
      input.change_summary ??
      `AI apply — ${acceptedIds.length} recommendation(s) applied`,
    created_by: input.created_by ?? null,
  })
  return { draft, applied_count: acceptedIds.length, usage: result.usage }
}

// ─── prompts ───────────────────────────────────────────────────────────────
//
// The system prompts that drive the AI review and apply flows are themselves
// managed prompt definitions (seeded by osImportAiPrompts under the keys
// `prompt/ai-review-system` and `prompt/ai-review-apply`). The CEO can edit
// them through the standard Playbooks UI; the next AI Review run picks up
// the new published version automatically.
//
// loadManagedPrompt looks up a prompt definition by key and returns the
// content_body of its current published version. Any failure (missing
// definition, missing version, repo lookup error) falls back to the
// hardcoded default constant from osImportAiPrompts so the system stays
// usable on a fresh DB or before the importer has been run.

function loadManagedPrompt(key, fallback) {
  try {
    const def = defRepo.findByKey(key)
    if (!def?.current_version_id) return fallback
    const v = defRepo.findVersionById(def.current_version_id)
    if (!v?.content_body) return fallback
    return v.content_body
  } catch {
    return fallback
  }
}

function getReviewSystemPrompt() {
  return loadManagedPrompt(AI_REVIEW_SYSTEM_KEY, AI_REVIEW_SYSTEM_PROMPT_DEFAULT)
}

function getApplySystemPrompt() {
  return loadManagedPrompt(AI_APPLY_SYSTEM_KEY, AI_APPLY_SYSTEM_PROMPT_DEFAULT)
}

function buildReviewPrompt(definition, version, mode, evidence) {
  const lines = []
  lines.push(`# Review request — mode: ${mode}`)
  lines.push('')
  lines.push(`**Definition type:** ${definition.definition_type}`)
  lines.push(`**Key:** ${definition.key}`)
  if (definition.owner_domain) lines.push(`**Owner domain:** ${definition.owner_domain}`)
  lines.push(`**Current version:** v${version.version_number}`)
  lines.push('')

  if (evidence?.attempts?.length || evidence?.validation?.total_classified) {
    lines.push('## Observed runtime evidence')
    if (evidence.validation && evidence.validation.total_results > 0) {
      const v = evidence.validation
      lines.push(
        `- ${v.total_results} validation result(s) recorded: ` +
        `${v.passed} passed / ${v.failed} failed / ${v.partial} partial / ${v.not_evaluable} not_evaluable` +
        (v.pass_rate != null ? ` (pass rate ${(v.pass_rate * 100).toFixed(0)}%)` : '')
      )
      if (v.classification_summary) lines.push(`- Drift breakdown: ${v.classification_summary}`)
    }
    if (evidence.attempts.length > 0) {
      lines.push(`- Recent attempts:`)
      for (const a of evidence.attempts) {
        lines.push(`  - [${a.status}] ${a.engine_type ?? 'unknown'} · ${a.summary ?? '(no summary)'}`)
      }
    }
    lines.push('')
  }

  lines.push('## Current content_body')
  lines.push('```')
  lines.push(version.content_body ?? '')
  lines.push('```')
  lines.push('')
  lines.push('Please suggest concrete improvements as JSON wrapped in <recommendations> tags.')
  return lines.join('\n')
}

function buildApplyPrompt(definition, version, original, recommendations) {
  const lines = []
  lines.push(`# Apply request`)
  lines.push('')
  lines.push(`**Definition:** ${definition.key} (v${version.version_number})`)
  lines.push('')
  lines.push('## Recommendations to apply')
  recommendations.forEach((rec, i) => {
    lines.push(`### ${i + 1}. [${rec.kind ?? 'note'}] ${rec.title ?? '(no title)'}`)
    if (rec.description) lines.push(rec.description)
    if (rec.target) lines.push(`*Target:* ${rec.target}`)
    lines.push('')
  })
  lines.push('## Original content_body')
  lines.push('```')
  lines.push(original)
  lines.push('```')
  lines.push('')
  lines.push('Return the edited body wrapped in <content>...</content> tags. Do not include anything else.')
  return lines.join('\n')
}

// ─── parsing ───────────────────────────────────────────────────────────────

/**
 * Parse a model response into a clean recommendations list.
 *
 * Returns:
 *   - null when the response contained no parseable envelope at all
 *     (so the caller can surface "model didn't follow the format" + raw text)
 *   - [] when the envelope was found but the model returned an empty
 *     recommendations array (the model is genuinely happy with the content)
 *   - [...] otherwise
 */
export function parseRecommendations(text) {
  if (typeof text !== 'string' || text.length === 0) return null

  // Try every reasonable shape the model might emit. Order matters: most
  // specific first, then progressively more tolerant fallbacks.
  const candidates = []

  // 1) <recommendations>...</recommendations> with closing tag
  const taggedClosed = text.match(/<recommendations>([\s\S]*?)<\/recommendations>/i)
  if (taggedClosed) candidates.push(taggedClosed[1])

  // 2) <recommendations>...EOF (no closing tag — model often forgets)
  const taggedOpen = text.match(/<recommendations>([\s\S]*)$/i)
  if (taggedOpen) candidates.push(taggedOpen[1])

  // 3) Bare JSON object containing the whole text
  const braceStart = text.indexOf('{')
  const braceEnd = text.lastIndexOf('}')
  if (braceStart !== -1 && braceEnd > braceStart) {
    candidates.push(text.slice(braceStart, braceEnd + 1))
  }

  // 4) Bare JSON array
  const arrStart = text.indexOf('[')
  const arrEnd = text.lastIndexOf(']')
  if (arrStart !== -1 && arrEnd > arrStart) {
    candidates.push(text.slice(arrStart, arrEnd + 1))
  }

  let recList = null
  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    let parsed
    try { parsed = JSON.parse(trimmed) } catch { continue }
    // Accept either { recommendations: [...] } or a bare array
    if (Array.isArray(parsed)) {
      recList = parsed
      break
    }
    if (parsed && Array.isArray(parsed.recommendations)) {
      recList = parsed.recommendations
      break
    }
  }
  if (!recList) return null

  const out = []
  recList.slice(0, RECOMMENDATION_LIMIT).forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return
    const kind = VALID_RECOMMENDATION_KINDS.includes(raw.kind) ? raw.kind : 'note'
    const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `r${i + 1}`
    const title = typeof raw.title === 'string' ? raw.title.slice(0, 200) : ''
    const description = typeof raw.description === 'string' ? raw.description : ''
    const target = typeof raw.target === 'string' ? raw.target : null
    if (!title && !description) return
    out.push({ id, kind, title, description, target })
  })
  return out
}

/**
 * Extract the edited content body from the apply response. Looks for the
 * <content>...</content> envelope first, then falls back to the raw text
 * stripped of any leading commentary above the first triple backtick.
 * Returns null when nothing usable is found.
 */
export function parseAppliedContent(text) {
  if (typeof text !== 'string' || text.length === 0) return null
  const tagged = text.match(/<content>([\s\S]*?)<\/content>/i)
  if (tagged) return tagged[1]
  return null
}

// ─── evidence injection ───────────────────────────────────────────────────

function loadEvidenceForReview(definitionId, scope) {
  // Pull a small slice of recent attempts that have validation results for
  // this definition, plus the aggregate validation summary. Best-effort;
  // any failure here returns an empty evidence block rather than aborting
  // the whole review (the model can still review the prose).
  try {
    const attemptsResult = evidenceQuery.listAttemptsForDefinition(definitionId, {})
    const summaryResult = evidenceQuery.getValidationSummary(definitionId)

    const limit = scope === 'all' ? attemptsResult.attempts.length : RECENT_ATTEMPTS_FOR_EVIDENCE
    const attempts = attemptsResult.attempts.slice(0, limit).map((a) => ({
      status: a.status,
      engine_type: a.engine_type,
      summary: a.summary,
    }))

    const status = summaryResult.status
    const cls = summaryResult.classification
    const classification_summary = formatClassificationSummary(cls?.counts ?? {})

    return {
      attempts,
      validation: {
        total_results: status.total,
        passed: status.counts.passed,
        failed: status.counts.failed,
        partial: status.counts.partial,
        not_evaluable: status.counts.not_evaluable,
        pass_rate: status.pass_rate,
        classification_summary,
        total_classified: cls?.total_classified ?? 0,
      },
      summary: {
        attempts_included: attempts.length,
        validation_total: status.total,
      },
    }
  } catch {
    return null
  }
}

function formatClassificationSummary(counts) {
  const entries = Object.entries(counts)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${k}=${v}`)
  return entries.length > 0 ? entries.join(', ') : null
}

// ─── stub fallback ─────────────────────────────────────────────────────────

function stubResult({ definitionId, definition, model, mode, scope, notice }) {
  return {
    definition_id: definitionId ?? definition?.id,
    definition_key: definition?.key,
    model,
    mode,
    scope: scope ?? null,
    source: 'stub',
    generated_at: new Date().toISOString(),
    recommendations: [],
    raw_text: null,
    usage: null,
    notice: notice ?? 'AI review is unavailable; returning the empty stub envelope.',
    evidence_summary: null,
  }
}

// Exposed for tests + the future "show me the active prompt" UI affordance.
export { getReviewSystemPrompt, getApplySystemPrompt }
export const _VALID_RECOMMENDATION_KINDS = VALID_RECOMMENDATION_KINDS
