/**
 * @module osImportCliReviewPrompts
 * Seeds the CLI review pipeline prompts as managed definitions.
 * Four prompts used by osCliReviewService:
 *   1. prompt/cli-review — the read-only investigation prompt
 *   2. prompt/cli-apply — the write-enabled apply prompt
 *   3. prompt/cli-verify — the independent verification prompt
 *   4. prompt/cli-registry-update — the registry update prompt
 *
 * Eat-your-own-dogfood: these prompts are editable through the
 * workflows page like any other managed definition.
 */
import { upsertDefinition, tally } from './osImportUtils.js'

export const CLI_REVIEW_KEY = 'prompt/cli-review'
export const CLI_APPLY_KEY = 'prompt/cli-apply'
export const CLI_VERIFY_KEY = 'prompt/cli-verify'
export const CLI_REGISTRY_UPDATE_KEY = 'prompt/cli-registry-update'

export const CLI_REVIEW_PROMPT_DEFAULT =
  `You are reviewing a workflow in this project. ` +
  `Read the registry entry, trace execution paths through the actual source code, ` +
  `and find contradictions, gaps, and cross-file issues. ` +
  `Check that playbook instructions align with validations and parser contracts. ` +
  `For shared files, verify changes work for ALL consuming workflows. ` +
  `Output findings as JSON in <recommendations> tags.`

export const CLI_APPLY_PROMPT_DEFAULT =
  `Implement the approved changes. For shared files, verify changes work for ALL consuming workflows. ` +
  `Check playbook ↔ validation ↔ parser contract alignment after edits. ` +
  `Run the test suite after all edits. Report files changed and test results in <changes> tags.`

export const CLI_VERIFY_PROMPT_DEFAULT =
  `Independently verify changes made by a previous agent. ` +
  `Check the registry for shared files. For each changed file, verify compatibility with all consuming workflows. ` +
  `Check cross-file and cross-workflow consistency. Run tests. ` +
  `Output verdict in <verification> tags.`

export const CLI_REGISTRY_UPDATE_PROMPT_DEFAULT =
  `Update the workflow registry to reflect the actual codebase. ` +
  `Read ALL execution paths: task workflows (taskPromptBuilder, taskRunnerService, orchestratorService, cliTaskRunner, validationService, playbooks), ` +
  `operational workflows (projectChatService, ideasLabService, marketValidationService, scanService, dexReviewService, pipelineExecutor, gateService, qaBugRoutingService, planService, schedulerService), ` +
  `and meta workflows (osAiReviewService, osCliReviewService, osWorkflowAiReview). ` +
  `Search for ALL parser contract markers. Update osWorkflowRegistry.js with correct members, execution_flow, connections, and alternatives. ` +
  `Also search for hardcoded prompt strings in service files that are NOT registered as managed definitions — flag them. ` +
  `Update importers if needed. Run tests to verify.`

const CLI_REVIEW_PROMPTS = [
  {
    key: CLI_REVIEW_KEY,
    title: 'CLI Review — investigation prompt',
    owner_domain: 'system',
    content_body: CLI_REVIEW_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osCliReviewService.dispatchReview',
      notes: 'Drives the CLI review flow. The full prompt is built dynamically by buildReviewPrompt() using this as the base instruction set. Editing this changes how the CLI agent investigates workflows.',
    },
  },
  {
    key: CLI_APPLY_KEY,
    title: 'CLI Review — apply prompt',
    owner_domain: 'system',
    content_body: CLI_APPLY_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osCliReviewService.dispatchApply',
      notes: 'Drives the CLI apply flow. The full prompt is built dynamically by buildApplyPrompt() using this as the base instruction set.',
    },
  },
  {
    key: CLI_VERIFY_KEY,
    title: 'CLI Review — verify prompt',
    owner_domain: 'system',
    content_body: CLI_VERIFY_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osCliReviewService.dispatchVerify',
      notes: 'Drives the CLI verification flow. Editing this changes how the independent verification agent checks proposed changes.',
    },
  },
  {
    key: CLI_REGISTRY_UPDATE_KEY,
    title: 'CLI Review — registry update prompt',
    owner_domain: 'system',
    content_body: CLI_REGISTRY_UPDATE_PROMPT_DEFAULT,
    metadata: {
      role: 'system',
      consumer: 'osCliReviewService.dispatchRegistryUpdate',
      notes: 'Drives the Update Registry button on the workflows page. The CLI agent reads this + the full dynamic prompt to understand what to do. Editing this changes how the agent scans and updates the registry.',
    },
  },
]

/** Seed CLI review prompts into the definition store. */
export function importCliReviewPrompts() {
  const summary = {}
  const items = []
  for (const spec of CLI_REVIEW_PROMPTS) {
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
    tally(summary, 'cli_review_prompts', action)
    items.push({ key: spec.key, action, definition_id: definition.id })
  }
  return { summary, items }
}
