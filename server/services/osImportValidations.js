/**
 * @module osImportValidations
 * Seeds os_definitions for the 9 validation subsystems described in
 * docs/validation_playbooks_prompts_os/03-phase-1-inventory-and-foundations.md.
 *
 * Phase 4 hardening (Piece A1): now reads the actual validation source
 * file from disk and stores its full content as content_body so the
 * Playbooks UI can show the real check logic, not just "scope: files,
 * tests, architecture, AC".
 */
import { upsertDefinition, tally } from './osImportUtils.js'
import { _readSourceFile as readSourceFile } from './osImportPrompts.js'

const VALIDATION_SYSTEMS = [
  {
    key: 'validation/task-completion',
    title: 'Task completion checks',
    owner_domain: 'engineering',
    source_file: 'server/services/validationService.js',
    scope: 'files, tests, architecture, AC',
  },
  {
    key: 'validation/nudge-and-timeout',
    title: 'Nudge + timeout enforcement',
    owner_domain: 'system',
    source_file: 'server/services/taskRunnerService.js',
    scope: 'TASK_COMPLETE enforcement (max 2 nudges, 30-min timeout)',
  },
  {
    key: 'validation/qa-bug-routing',
    title: 'QA bug routing',
    owner_domain: 'qa',
    source_file: 'server/services/qaBugRoutingService.js',
    scope: 'BUG_FIXES parsing + task creation',
  },
  {
    key: 'validation/market-validation',
    title: 'Market validation',
    owner_domain: 'discovery',
    source_file: 'server/services/marketValidationService.js',
    scope: 'proposal/idea/project validation',
  },
  {
    key: 'validation/section-schemas',
    title: 'Validation section schemas',
    owner_domain: 'discovery',
    source_file: 'server/services/validationSchemas.js',
    scope: 'structured section schemas',
  },
  {
    key: 'validation/gates',
    title: 'Gate validation',
    owner_domain: 'system',
    source_file: 'server/services/gateService.js',
    scope: 'stage advancement requirements',
  },
  {
    key: 'validation/pipeline-execution',
    title: 'Pipeline execution',
    owner_domain: 'system',
    source_file: 'server/services/pipelineExecutor.js',
    scope: 'task ordering + manual work',
  },
  {
    key: 'validation/impact-assessment',
    title: 'Impact assessment',
    owner_domain: 'product',
    source_file: 'server/services/impactService.js',
    scope: 'brief change impact',
  },
  {
    key: 'validation/dex-review',
    title: 'Dex review',
    owner_domain: 'system',
    source_file: 'server/services/dexReviewService.js',
    scope: 'project review',
  },
]

export function importValidations(opts = {}) {
  const repoRoot = opts.repoRoot ?? process.cwd()
  const summary = {}
  const items = []
  for (const spec of VALIDATION_SYSTEMS) {
    const { content, sourceMissing } = readSourceFile(repoRoot, spec.source_file)
    const metadata = {
      source_file: spec.source_file,
      scope: spec.scope,
      ...(sourceMissing ? { _source_missing: true } : {}),
    }
    const { definition, action } = upsertDefinition({
      key: spec.key,
      definition_type: 'validation',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: content,
      content_format: 'text',
      metadata,
      status: 'published',
    })
    tally(summary, 'validations', action)
    items.push({ key: spec.key, action, definition_id: definition.id, source_missing: sourceMissing })
  }
  return { summary, items }
}

export const _VALIDATION_SYSTEMS = VALIDATION_SYSTEMS
