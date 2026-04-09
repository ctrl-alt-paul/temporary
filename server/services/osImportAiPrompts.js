/**
 * @module osImportAiPrompts
 * Seeds the OS's own AI review/apply system prompts as managed prompt
 * definitions. The OS exists to manage prompts; its own prompts should
 * be no exception. After Piece A2, the CEO can edit the AI review system
 * prompt and the AI apply system prompt through the standard Playbooks
 * UI, and osAiReviewService picks up the published version at request
 * time.
 *
 * Phase 4 hardening (Piece A2). The osAiReviewService still ships hardcoded
 * fallback constants so the system stays usable when these definitions
 * haven't been seeded yet (e.g. fresh DB, importer not run).
 */
import { upsertDefinition, tally } from './osImportUtils.js'

// Single source of truth for the system prompts.
// osAiReviewService imports the same constants as fallbacks.

export const AI_REVIEW_SYSTEM_PROMPT_DEFAULT =
  `You are an editorial reviewer for a managed library of operating playbooks, ` +
  `prompts, validation rules, and parser contracts. Your job is to suggest ` +
  `concrete, narrow improvements to a single definition's content_body. ` +
  `Always respond with a JSON object on a single line wrapped in <recommendations> ` +
  `tags, matching this schema:\n\n` +
  `{"recommendations":[{"id":"r1","kind":"edit_content|add_section|remove_section|note|rewrite",` +
  `"title":"short title","description":"what to change and why","target":"section/line context"}]}\n\n` +
  `Return at most 12 recommendations. If the content looks healthy, ` +
  `return an empty recommendations array. Do not include any other text outside the tags.`

export const AI_APPLY_SYSTEM_PROMPT_DEFAULT =
  `You are a careful copy editor applying a list of pre-approved recommendations ` +
  `to an existing definition body. Your job is to produce the edited body verbatim — ` +
  `no commentary, no explanation, no markdown fences. Wrap the entire edited body ` +
  `in <content>...</content> tags exactly once. Preserve every character of the ` +
  `original that the recommendations do not touch. Apply each recommendation as ` +
  `closely to its description as possible. If a recommendation is unclear, leave ` +
  `that section unchanged rather than guessing.`

export const AI_REVIEW_SYSTEM_KEY = 'prompt/ai-review-system'
export const AI_APPLY_SYSTEM_KEY  = 'prompt/ai-review-apply'

const AI_PROMPTS = [
  {
    key: AI_REVIEW_SYSTEM_KEY,
    title: 'AI Review — system prompt',
    owner_domain: 'system',
    content_body: AI_REVIEW_SYSTEM_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osAiReviewService.reviewDefinition',
      notes: 'Drives the AI review flow. Editing this changes how the model is asked to review every managed definition. Edits take effect immediately on the next AI Review run.',
    },
  },
  {
    key: AI_APPLY_SYSTEM_KEY,
    title: 'AI Review — apply prompt',
    owner_domain: 'system',
    content_body: AI_APPLY_SYSTEM_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osAiReviewService.applyRecommendations',
      notes: 'Drives the AI apply flow (the second LLM call that actually edits content_body). Editing this changes how accepted recommendations are applied.',
    },
  },
]

export function importAiPrompts() {
  const summary = {}
  const items = []
  for (const spec of AI_PROMPTS) {
    const { definition, action } = upsertDefinition({
      key: spec.key,
      definition_type: 'prompt',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: spec.content_body,
      content_format: 'text',
      metadata: spec.metadata,
      status: 'published',
    })
    tally(summary, 'ai_prompts', action)
    items.push({ key: spec.key, action, definition_id: definition.id })
  }
  return { summary, items }
}

export const _AI_PROMPTS = AI_PROMPTS
