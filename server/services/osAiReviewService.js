/**
 * @module osAiReviewService
 * Stub implementation of the AI review/draft endpoints. Returns a structured
 * recommendation envelope so the API contract is stable for the future
 * Phase 4 Task 04 management UI work, but does not invoke any model.
 *
 * Per the Phase 2.4 spec: "AI review returns recommendations, not direct
 * mutations" — this stub returns an empty recommendation list flagged with
 * `source: 'stub'`. Real model integration is Phase 4 Task 04.
 *
 * Phase 2 Task 04 — backs POST /api/os/definitions/:id/ai-review and
 * POST /api/os/definitions/:id/ai-draft.
 */
import * as defService from './osDefinitionService.js'
import * as versionService from './osVersionService.js'

/**
 * Generate review recommendations for a definition. Stub returns no
 * recommendations — callers should treat the structured shape as the
 * stable contract and ignore the empty payload.
 */
export function reviewDefinition(definitionId, opts = {}) {
  const definition = defService.getDefinition(definitionId)
  return {
    definition_id: definition.id,
    definition_key: definition.key,
    model: opts.model ?? null,
    mode: opts.mode ?? 'default',
    source: 'stub',
    generated_at: new Date().toISOString(),
    recommendations: [],
    notice: 'AI review is stubbed in Phase 2; real model integration arrives in Phase 4 Task 04.',
  }
}

/**
 * Create a draft version from approved AI suggestions. The Phase 2 stub
 * accepts a `content_body` directly so the contract works without a real
 * model in the loop. Future Phase 4 implementations will accept structured
 * `suggestions` and apply them to the published content.
 *
 * @param {string} definitionId
 * @param {object} input
 * @param {string} [input.content_body] full draft body to use
 * @param {object} [input.metadata]
 * @param {string} [input.change_summary]
 * @param {string} [input.created_by]
 */
export function createDraftFromReview(definitionId, input = {}) {
  defService.getDefinition(definitionId) // 404 guard
  return versionService.createDraft(definitionId, {
    content_body: input.content_body,
    metadata: input.metadata,
    change_summary: input.change_summary ?? 'created from AI review (Phase 2 stub)',
    created_by: input.created_by ?? null,
  })
}
