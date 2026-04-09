/**
 * @module osImportValidations
 * Seeds os_definitions for the 9 validation subsystems described in
 * docs/validation_playbooks_prompts_os/03-phase-1-inventory-and-foundations.md.
 * Stored content is descriptive metadata only — actual validation services
 * remain in code until Phase 5 cutover.
 */
import { upsertDefinition, tally } from './osImportUtils.js'

const VALIDATION_SYSTEMS = [
  {
    key: 'validation/task-completion',
    title: 'Task completion checks',
    owner_domain: 'engineering',
    metadata: {
      source_file: 'server/services/validationService.js',
      scope: 'files, tests, architecture, AC',
    },
  },
  {
    key: 'validation/nudge-and-timeout',
    title: 'Nudge + timeout enforcement',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/taskRunnerService.js',
      scope: 'TASK_COMPLETE enforcement (max 2 nudges, 30-min timeout)',
    },
  },
  {
    key: 'validation/qa-bug-routing',
    title: 'QA bug routing',
    owner_domain: 'qa',
    metadata: {
      source_file: 'server/services/qaBugRoutingService.js',
      scope: 'BUG_FIXES parsing + task creation',
    },
  },
  {
    key: 'validation/market-validation',
    title: 'Market validation',
    owner_domain: 'discovery',
    metadata: {
      source_file: 'server/services/marketValidationService.js',
      scope: 'proposal/idea/project validation',
    },
  },
  {
    key: 'validation/section-schemas',
    title: 'Validation section schemas',
    owner_domain: 'discovery',
    metadata: {
      source_file: 'server/services/validationSchemas.js',
      scope: 'structured section schemas',
    },
  },
  {
    key: 'validation/gates',
    title: 'Gate validation',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/gateService.js',
      scope: 'stage advancement requirements',
    },
  },
  {
    key: 'validation/pipeline-execution',
    title: 'Pipeline execution',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/pipelineExecutor.js',
      scope: 'task ordering + manual work',
    },
  },
  {
    key: 'validation/impact-assessment',
    title: 'Impact assessment',
    owner_domain: 'product',
    metadata: {
      source_file: 'server/services/impactService.js',
      scope: 'brief change impact',
    },
  },
  {
    key: 'validation/dex-review',
    title: 'Dex review',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/dexReviewService.js',
      scope: 'project review',
    },
  },
]

export function importValidations() {
  const summary = {}
  const items = []
  for (const spec of VALIDATION_SYSTEMS) {
    const { definition, action } = upsertDefinition({
      key: spec.key,
      definition_type: 'validation',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: JSON.stringify(spec.metadata, null, 2),
      content_format: 'json',
      metadata: spec.metadata,
      status: 'published',
    })
    tally(summary, 'validations', action)
    items.push({ key: spec.key, action, definition_id: definition.id })
  }
  return { summary, items }
}

export const _VALIDATION_SYSTEMS = VALIDATION_SYSTEMS
