/**
 * @module osImportPrompts
 * Seeds os_definitions with the 10 prompt systems described in
 * docs/validation_playbooks_prompts_os/03-phase-1-inventory-and-foundations.md.
 *
 * Phase 4 hardening (Piece A1): instead of storing only metadata stubs,
 * the importer now reads the actual prompt builder source file from disk
 * and stores its full content as content_body. The CEO-facing UI can now
 * render the real prompt text, not "see source/file/path.js".
 *
 * Source files are read once per import. Missing files are surfaced via
 * a `_source_missing: true` metadata flag rather than aborting — keeps
 * the importer idempotent and partially-runnable on partial repos.
 */
import fs from 'node:fs'
import path from 'node:path'
import { upsertDefinition, tally } from './osImportUtils.js'

const PROMPT_SYSTEMS = [
  {
    key: 'task-prompt/engineering',
    title: 'Engineering task prompt',
    owner_domain: 'engineering',
    source_file: 'server/prompts/taskPromptBuilder.js',
    builder: 'buildEngineeringPrompt',
    notes: 'Injects playbook + project context + testing instructions',
  },
  {
    key: 'task-prompt/standard',
    title: 'Standard task prompt',
    owner_domain: 'system',
    source_file: 'server/prompts/taskPromptBuilder.js',
    builder: 'buildStandardPrompt',
    notes: 'For design/QA/ops/marketing/product',
  },
  {
    key: 'task-prompt/cli',
    title: 'CLI task prompt',
    owner_domain: 'system',
    source_file: 'server/prompts/taskPromptBuilder.js',
    builder: 'buildCliTaskPrompt',
    notes: 'Strips TASK_COMPLETE marker for CLI',
  },
  {
    key: 'project-chat/system-prompt',
    title: 'Project chat system prompt',
    owner_domain: 'project_chat',
    source_file: 'server/prompts/projectChatPromptBuilder.js',
    builder: 'buildCliSystemPrompt',
    notes: 'Dex role, task table, canvas state, sort rules, description format',
  },
  {
    key: 'ideas-lab/system-prompt',
    title: 'Ideas lab system prompt',
    owner_domain: 'discovery',
    source_file: 'server/prompts/ideasLabPromptBuilder.js',
    builder: 'buildIdeasLabSystemPrompt',
    notes: 'Canvas extraction rules',
  },
  {
    key: 'market-validation/preamble',
    title: 'Market validation prompt',
    owner_domain: 'discovery',
    source_file: 'server/prompts/validationPrompts.js',
    builder: 'buildValidationPreamble',
    notes: 'Multi-pass analysis with search',
  },
  {
    key: 'market-validation/challenge',
    title: 'Validation challenge prompt',
    owner_domain: 'discovery',
    source_file: 'server/prompts/validationPrompts.js',
    builder: 'VALIDATION_CHALLENGE_SYSTEM_PROMPT',
    notes: "Devil's advocate review",
  },
  {
    key: 'discovery/scan-prompts',
    title: 'Scan prompts',
    owner_domain: 'discovery',
    source_file: 'server/prompts/scanPrompts.js',
    notes: 'Discovery scan instructions',
  },
  {
    key: 'review/dex-review',
    title: 'Dex review prompt',
    owner_domain: 'system',
    source_file: 'server/services/dexReviewService.js',
    notes: 'Project review',
  },
  {
    key: 'task-runner/nudge',
    title: 'Task runner nudge prompt',
    owner_domain: 'system',
    source_file: 'server/services/taskRunnerService.js',
    notes: 'Nudge protocol prompts (max 2 nudges, 30-min hard timeout)',
  },
  {
    key: 'review/task-execution',
    title: 'Task execution review prompt',
    owner_domain: 'project_chat',
    source_file: 'server/prompts/projectChatPromptBuilder.js',
    builder: 'buildReviewSystemPrompt(type=execution)',
    notes: 'Reviews HOW tasks ran — prompt assembly, agent behaviour, parsing, validation, retries, gate logic',
  },
  {
    key: 'review/code-quality',
    title: 'Code quality review prompt',
    owner_domain: 'project_chat',
    source_file: 'server/prompts/projectChatPromptBuilder.js',
    builder: 'buildReviewSystemPrompt(type=code)',
    notes: 'Reviews WHAT agents produced — output files, spec compliance, bugs, completeness',
  },
  {
    key: 'review/workflow-rules',
    title: 'Workflow rules review prompt',
    owner_domain: 'project_chat',
    source_file: 'server/prompts/projectChatPromptBuilder.js',
    builder: 'buildReviewSystemPrompt(type=workflow)',
    notes: 'Reviews THE RULES — playbooks, prompts, validation definitions, parser contracts, gate logic',
  },
  {
    key: 'review/full',
    title: 'Full review prompt',
    owner_domain: 'project_chat',
    source_file: 'server/prompts/projectChatPromptBuilder.js',
    builder: 'buildReviewSystemPrompt(type=full)',
    notes: 'Comprehensive review — execution + code quality + workflow rules combined',
  },
]

export function importPrompts(opts = {}) {
  const repoRoot = opts.repoRoot ?? process.cwd()
  const summary = {}
  const items = []

  for (const spec of PROMPT_SYSTEMS) {
    const { content, sourceMissing } = readSourceFile(repoRoot, spec.source_file)
    const metadata = {
      source_file: spec.source_file,
      builder: spec.builder ?? null,
      notes: spec.notes ?? null,
      ...(sourceMissing ? { _source_missing: true } : {}),
    }
    const { definition, action } = upsertDefinition({
      key: spec.key,
      definition_type: 'prompt',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: content,
      content_format: 'text',
      metadata,
      status: 'published',
    })
    tally(summary, 'prompts', action)
    items.push({ key: spec.key, action, definition_id: definition.id, source_missing: sourceMissing })
  }

  return { summary, items }
}

/** Read a source file relative to the repo root. Returns the empty string + a flag when missing. */
function readSourceFile(repoRoot, relPath) {
  if (!relPath) return { content: '', sourceMissing: false }
  const abs = path.join(repoRoot, relPath)
  try {
    return { content: fs.readFileSync(abs, 'utf8'), sourceMissing: false }
  } catch {
    return {
      content: `// source file not found: ${relPath}\n// rerun the importer once the file exists`,
      sourceMissing: true,
    }
  }
}

export const _PROMPT_SYSTEMS = PROMPT_SYSTEMS
export { readSourceFile as _readSourceFile }
