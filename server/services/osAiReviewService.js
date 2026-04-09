/**
 * @module osAiReviewService
 * AI review and AI draft endpoints for managed OS definitions.
 *
 * Phase 2 Task 04 shipped as a stub returning {source:'stub', recommendations:[]}.
 * Phase 4 Task 04 (this revision) wires a real LLM call via the gateway:
 *
 *   - reviewDefinition(definitionId, { model, mode, scope })
 *       Loads the definition + current published version, builds a focused
 *       review prompt, calls gatewayHttpClient.chatCompletion, parses the
 *       structured JSON response into a list of typed recommendations.
 *       Falls back gracefully to source='stub' when the gateway is
 *       unavailable or the response can't be parsed (so the UI never
 *       silently fails — it always gets a stable envelope).
 *
 *   - createDraftFromReview(definitionId, { content_body, applied_recommendation_ids, … })
 *       Creates a draft version via osVersionService.createDraft. Records
 *       applied_recommendation_ids in the version's metadata so the audit
 *       trail shows which AI suggestions produced this draft.
 *
 * The injected `gateway` parameter allows tests to substitute a mock
 * chatCompletion without touching the real network.
 */
import * as defService from './osDefinitionService.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as versionService from './osVersionService.js'
import * as gatewayClient from './gatewayHttpClient.js'

const VALID_RECOMMENDATION_KINDS = ['edit_content', 'add_section', 'remove_section', 'note', 'rewrite']
const RECOMMENDATION_LIMIT = 12
const REVIEW_MODELS_DEFAULT_MAX_TOKENS = 4096

/**
 * Run an AI review against a definition.
 *
 * @param {string} definitionId
 * @param {object} [opts]
 * @param {string} [opts.model]                model id (passed through to the gateway)
 * @param {'default'|'critique'|'tighten'} [opts.mode='default']  review style hint baked into the prompt
 * @param {string} [opts.scope='recent']      evidence scope hint (informational only at this stage)
 * @param {object} [opts.gateway]             injected gateway client (defaults to real one); used by tests
 */
export async function reviewDefinition(definitionId, opts = {}) {
  const definition = defService.getDefinition(definitionId)
  const currentVersion = definition.current_version_id
    ? defRepo.findVersionById(definition.current_version_id)
    : null

  const model = opts.model ?? null
  const mode = opts.mode ?? 'default'
  const scope = opts.scope ?? 'recent'
  const gateway = opts.gateway ?? gatewayClient

  if (!currentVersion) {
    return stubResult({ definitionId, definition, model, mode, notice: 'No published version to review yet.' })
  }

  const prompt = buildReviewPrompt(definition, currentVersion, mode)
  const sessionKey = `os-ai-review:${definition.id}:${Date.now()}`

  let llmResult
  try {
    llmResult = await gateway.chatCompletion(
      sessionKey,
      [
        { role: 'system', content: REVIEW_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      { model, maxTokens: REVIEW_MODELS_DEFAULT_MAX_TOKENS },
    )
  } catch (err) {
    return stubResult({
      definitionId, definition, model, mode,
      notice: `AI review unavailable: ${(err && err.message) || 'unknown error'}`,
    })
  }

  if (llmResult?.error || !llmResult?.text) {
    return stubResult({
      definitionId, definition, model, mode,
      notice: `AI review unavailable: ${llmResult?.error || 'empty response'}`,
    })
  }

  const recommendations = parseRecommendations(llmResult.text)
  return {
    definition_id: definition.id,
    definition_key: definition.key,
    model,
    mode,
    scope,
    source: 'llm',
    generated_at: new Date().toISOString(),
    recommendations,
    usage: llmResult.usage ?? null,
    notice: recommendations.length === 0
      ? 'Model returned no recommendations.'
      : null,
  }
}

/**
 * Create a draft version from approved AI suggestions.
 *
 * Accepts either a full content_body OR a list of approved recommendation
 * ids (in which case the caller is responsible for assembling the new
 * content; this service just records the linkage).
 *
 * @param {string} definitionId
 * @param {object} input
 * @param {string} [input.content_body]
 * @param {string[]} [input.applied_recommendation_ids]
 * @param {string} [input.change_summary]
 * @param {string} [input.created_by]
 */
export function createDraftFromReview(definitionId, input = {}) {
  defService.getDefinition(definitionId) // 404 guard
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

// ─── prompt + parsing ──────────────────────────────────────────────────────

const REVIEW_SYSTEM_PROMPT =
  `You are an editorial reviewer for a managed library of operating playbooks, ` +
  `prompts, validation rules, and parser contracts. Your job is to suggest ` +
  `concrete, narrow improvements to a single definition's content_body. ` +
  `Always respond with a JSON object on a single line wrapped in <recommendations> ` +
  `tags, matching this schema:\n\n` +
  `{"recommendations":[{"id":"r1","kind":"edit_content|add_section|remove_section|note|rewrite",` +
  `"title":"short title","description":"what to change and why","target":"section/line context"}]}\n\n` +
  `Return at most ${RECOMMENDATION_LIMIT} recommendations. If the content looks healthy, ` +
  `return an empty recommendations array. Do not include any other text outside the tags.`

function buildReviewPrompt(definition, version, mode) {
  const lines = []
  lines.push(`# Review request — mode: ${mode}`)
  lines.push('')
  lines.push(`**Definition type:** ${definition.definition_type}`)
  lines.push(`**Key:** ${definition.key}`)
  if (definition.owner_domain) lines.push(`**Owner domain:** ${definition.owner_domain}`)
  lines.push(`**Current version:** v${version.version_number}`)
  lines.push('')
  lines.push('## Current content_body')
  lines.push('```')
  lines.push(version.content_body ?? '')
  lines.push('```')
  lines.push('')
  lines.push('Please suggest concrete improvements as JSON wrapped in <recommendations> tags.')
  return lines.join('\n')
}

/**
 * Parse the model's response into a clean recommendations list. Tolerant of
 * surrounding chat-style chatter; looks for the <recommendations>…</recommendations>
 * envelope first, then falls back to a raw JSON parse, then returns [] on
 * any failure (the caller treats an empty list as "model returned no
 * recommendations").
 */
export function parseRecommendations(text) {
  if (typeof text !== 'string' || text.length === 0) return []
  let payload = null

  const tagged = text.match(/<recommendations>([\s\S]*?)<\/recommendations>/i)
  if (tagged) {
    try { payload = JSON.parse(tagged[1].trim()) } catch { /* fall through */ }
  }
  if (!payload) {
    // Try locating a bare JSON object with a `recommendations` key.
    const braceStart = text.indexOf('{')
    const braceEnd = text.lastIndexOf('}')
    if (braceStart !== -1 && braceEnd > braceStart) {
      try { payload = JSON.parse(text.slice(braceStart, braceEnd + 1)) } catch { /* fall through */ }
    }
  }
  if (!payload || !Array.isArray(payload.recommendations)) return []

  const out = []
  payload.recommendations.slice(0, RECOMMENDATION_LIMIT).forEach((raw, i) => {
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

function stubResult({ definitionId, definition, model, mode, notice }) {
  return {
    definition_id: definitionId,
    definition_key: definition.key,
    model,
    mode,
    scope: null,
    source: 'stub',
    generated_at: new Date().toISOString(),
    recommendations: [],
    usage: null,
    notice: notice ?? 'AI review is unavailable; returning the empty stub envelope.',
  }
}

export const _REVIEW_SYSTEM_PROMPT = REVIEW_SYSTEM_PROMPT
export const _VALID_RECOMMENDATION_KINDS = VALID_RECOMMENDATION_KINDS
