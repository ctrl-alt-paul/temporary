/**
 * @module osImportScheduler
 * Seeds os_definitions for the scheduler / work-queue / job-execution subsystems.
 * Per docs/validation_playbooks_prompts_os/03-phase-1-inventory-and-foundations.md:
 * job retry/budget logic is execution governance and belongs in the OS inventory.
 *
 * These are stored under definition_type='governance' (added in migration 040)
 * so inventory queries can cleanly separate execution governance from
 * validation systems instead of shoe-horning them under 'validation'.
 */
import { upsertDefinition, tally } from './osImportUtils.js'

const SCHEDULER_SYSTEMS = [
  {
    key: 'scheduler/work-queue',
    title: 'Work queue',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/workQueueService.js',
      scope: 'job CRUD, status transitions, retry, cost tracking',
    },
  },
  {
    key: 'scheduler/unified',
    title: 'Unified scheduler',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/schedulerService.js',
      scope: 'cron scheduling, monthly budget enforcement',
    },
  },
  {
    key: 'scheduler/job-run-log',
    title: 'Job run logging',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/jobRunLogService.js',
      scope: 'per-run execution log',
    },
  },
  {
    key: 'scheduler/job-memory',
    title: 'Job memory',
    owner_domain: 'system',
    metadata: {
      source_file: 'server/services/jobMemoryService.js',
      scope: 'persistent memory for recurring jobs',
    },
  },
  {
    key: 'scheduler/scan-scheduler',
    title: 'Scan scheduler',
    owner_domain: 'discovery',
    metadata: {
      source_file: 'server/services/scanScheduler.js',
      scope: 'cron-based scan profile execution',
    },
  },
]

export function importSchedulerSystems() {
  const summary = {}
  const items = []
  for (const spec of SCHEDULER_SYSTEMS) {
    const { definition, action } = upsertDefinition({
      key: spec.key,
      definition_type: 'governance',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: JSON.stringify(spec.metadata, null, 2),
      content_format: 'json',
      metadata: spec.metadata,
      status: 'published',
    })
    tally(summary, 'scheduler_systems', action)
    items.push({ key: spec.key, action, definition_id: definition.id })
  }
  return { summary, items }
}

export const _SCHEDULER_SYSTEMS = SCHEDULER_SYSTEMS
