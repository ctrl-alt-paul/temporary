/**
 * @module osImportPrompts
 * Seeds os_definitions with metadata for the 10 prompt systems described in
 * docs/validation_playbooks_prompts_os/03-phase-1-inventory-and-foundations.md.
 * Stored content is descriptive metadata only — actual prompt builders remain
 * in code until Phase 5 cutover.
 */
import { upsertDefinition, tally } from './osImportUtils.js'

const PROMPT_SYSTEMS = [
  {
    key: 'task-prompt/engineering',
    title: 'Engineering task prompt',
    owner_domain: 'engineering',
    metadata: {
      source_file: 'server/prompts/taskPromptBuilder.js',
      builder: 'buildEngineeringPrompt',
      notes: 'Injects playbook + project context + testing instructions',
    },
  },
  {
    key: 'task-prompt/standard',
    title: 'Standard task prompt',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/prompts/taskPromptBuilder.js',
      builder: 'buildStandardPrompt',
      notes: 'For design/QA/ops/marketing/product',
    },
  },
  {
    key: 'task-prompt/cli',
    title: 'CLI task prompt',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/prompts/taskPromptBuilder.js',
      builder: 'buildCliTaskPrompt',
      notes: 'Strips TASK_COMPLETE marker for CLI',
    },
  },
  {
    key: 'project-chat/system-prompt',
    title: 'Project chat system prompt',
    owner_domain: 'project_chat',
    metadata: {
      source_file: 'server/prompts/projectChatPromptBuilder.js',
      builder: 'buildCliSystemPrompt',
      notes: 'Dex role, task table, canvas state, sort rules, description format',
    },
  },
  {
    key: 'ideas-lab/system-prompt',
    title: 'Ideas lab system prompt',
    owner_domain: 'discovery',
    metadata: {
      source_file: 'server/prompts/ideasLabPromptBuilder.js',
      builder: 'buildIdeasLabSystemPrompt',
      notes: 'Canvas extraction rules',
    },
  },
  {
    key: 'market-validation/preamble',
    title: 'Market validation prompt',
    owner_domain: 'discovery',
    metadata: {
      source_file: 'server/prompts/validationPrompts.js',
      builder: 'buildValidationPreamble',
      notes: 'Multi-pass analysis with search',
    },
  },
  {
    key: 'market-validation/challenge',
    title: 'Validation challenge prompt',
    owner_domain: 'discovery',
    metadata: {
      source_file: 'server/prompts/validationPrompts.js',
      builder: 'VALIDATION_CHALLENGE_SYSTEM_PROMPT',
      notes: "Devil's advocate review",
    },
  },
  {
    key: 'discovery/scan-prompts',
    title: 'Scan prompts',
    owner_domain: 'discovery',
    metadata: {
      source_file: 'server/prompts/scanPrompts.js',
      notes: 'Discovery scan instructions',
    },
  },
  {
    key: 'review/dex-review',
    title: 'Dex review prompt',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/dexReviewService.js',
      notes: 'Project review',
    },
  },
  {
    key: 'task-runner/nudge',
    title: 'Task runner nudge prompt',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/taskRunnerService.js',
      notes: 'Nudge protocol prompts (max 2 nudges, 30-min hard timeout)',
    },
  },
]

export function importPrompts() {
  const summary = {}
  const items = []

  for (const spec of PROMPT_SYSTEMS) {
    const { definition, action } = upsertDefinition({
      key: spec.key,
      definition_type: 'prompt',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: JSON.stringify(spec.metadata, null, 2),
      content_format: 'json',
      metadata: spec.metadata,
      status: 'published',
    })
    tally(summary, 'prompts', action)
    items.push({ key: spec.key, action, definition_id: definition.id })
  }

  return { summary, items }
}

export const _PROMPT_SYSTEMS = PROMPT_SYSTEMS
