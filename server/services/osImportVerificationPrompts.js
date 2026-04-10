/**
 * @module osImportVerificationPrompts
 * Seeds the verification system prompts as managed prompt definitions.
 * Following the eat-your-own-dogfood principle from Piece A2 — every
 * prompt used by the OS is a managed definition the CEO can inspect
 * and edit.
 *
 * Two prompts:
 *   1. prompt/verify-review — checks whether review recommendations
 *      are accurate against the actual file content.
 *   2. prompt/verify-changes — checks whether proposed file edits
 *      are correct and cross-file consistent.
 *
 * Pass 4.2 of the visual-parity sweep.
 */
import { upsertDefinition, tally } from './osImportUtils.js'

export const VERIFY_REVIEW_KEY = 'prompt/verify-review'
export const VERIFY_CHANGES_KEY = 'prompt/verify-changes'

export const VERIFY_REVIEW_PROMPT_DEFAULT =
  `You are a fact-checker verifying AI-generated review recommendations ` +
  `against the actual source files of a workflow. For each recommendation ` +
  `provided, you must:\n\n` +
  `1. Find the specific text/section in the actual file content that the ` +
  `recommendation references\n` +
  `2. Determine whether the issue described actually exists\n` +
  `3. Assess whether the suggested fix is appropriate\n\n` +
  `For each recommendation, respond with a verdict object:\n` +
  `{"id":"<rec_id>","verdict":"confirmed|disputed|needs_refinement",` +
  `"evidence":"<quote from the actual file that supports your verdict>",` +
  `"reasoning":"<why you reached this verdict>",` +
  `"refinement":"<if needs_refinement, what the recommendation should say instead>"}\n\n` +
  `Wrap your entire response in <verification>{"verdicts":[...]}</verification> tags.\n` +
  `Be precise — quote actual text from the files. Do not hallucinate content ` +
  `that isn't there. If a recommendation references something that doesn't ` +
  `exist in the file, that's a dispute.`

export const VERIFY_CHANGES_PROMPT_DEFAULT =
  `You are a code reviewer verifying proposed file changes before they are ` +
  `applied. You receive the original content and proposed edited content for ` +
  `one or more files that are part of the same workflow — they are linked ` +
  `and must work together.\n\n` +
  `For each file, check:\n` +
  `1. Do the changes correctly implement the recommendations?\n` +
  `2. Do the changes break any existing logic?\n` +
  `3. Are the changes complete (no half-finished edits)?\n\n` +
  `Then check cross-file consistency:\n` +
  `4. If File A now references something, does File B still match?\n` +
  `5. Do format changes in one file align with parser expectations in another?\n` +
  `6. Are there any new contradictions introduced between files?\n\n` +
  `Respond with:\n` +
  `{"files":[{"definition_key":"<key>","verdict":"pass|has_issues",` +
  `"issues":["<specific issue>"]}],` +
  `"cross_file":{"verdict":"pass|has_issues","issues":["<specific issue>"]}}\n\n` +
  `Wrap your response in <verification>...</verification> tags.\n` +
  `Be specific — reference exact lines/sections. If everything looks good, ` +
  `return pass verdicts with empty issues arrays.`

const VERIFICATION_PROMPTS = [
  {
    key: VERIFY_REVIEW_KEY,
    title: 'Verify Review — system prompt',
    owner_domain: 'system',
    content_body: VERIFY_REVIEW_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osWorkflowReviewService.verifyReview',
      notes: 'Drives the "Verify Review" flow that fact-checks AI recommendations against actual file content. Editing this changes how recommendations are validated.',
    },
  },
  {
    key: VERIFY_CHANGES_KEY,
    title: 'Verify Changes — system prompt',
    owner_domain: 'system',
    content_body: VERIFY_CHANGES_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osWorkflowReviewService.verifyChanges',
      notes: 'Drives the "Verify Changes" flow that checks proposed file edits for correctness and cross-file consistency. Editing this changes how proposed changes are validated before approval.',
    },
  },
]

/** Seed verification prompts into the definition store. */
export function importVerificationPrompts() {
  const summary = {}
  const items = []
  for (const spec of VERIFICATION_PROMPTS) {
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
    tally(summary, 'verification_prompts', action)
    items.push({ key: spec.key, action, definition_id: definition.id })
  }
  return { summary, items }
}
