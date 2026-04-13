/**
 * @module osImportScheduler
 * Seeds os_definitions for the scheduler / work-queue / job-execution
 * subsystems under definition_type='governance'.
 *
 * Phase 4 hardening (Piece A1): now reads the actual service source file
 * from disk and stores its full content as content_body. The Playbooks UI
 * can show the real cron / retry / budget logic instead of "scope: cron
 * scheduling".
 */
import { upsertDefinition, tally } from './osImportUtils.js'
import { _readSourceFile as readSourceFile } from './osImportPrompts.js'

const SCHEDULER_SYSTEMS = [
  {
    key: 'scheduler/work-queue',
    title: 'Work queue',
    owner_domain: 'system',
    source_file: 'server/services/workQueueService.js',
    scope: 'job CRUD, status transitions, retry, cost tracking, system job validation',
  },
  {
    key: 'scheduler/unified',
    title: 'Unified scheduler',
    owner_domain: 'system',
    source_file: 'server/services/schedulerService.js',
    scope: 'cron scheduling, monthly budget enforcement, system job execution',
  },
  {
    key: 'scheduler/system-executor',
    title: 'System job executor',
    owner_domain: 'system',
    source_file: 'server/services/schedulerService.js',
    scope: 'allowlisted OS command execution for system jobs, per-step timeouts, process lifecycle',
  },
  {
    key: 'scheduler/job-run-log',
    title: 'Job run logging',
    owner_domain: 'system',
    source_file: 'server/services/jobRunLogService.js',
    scope: 'per-run execution log',
  },
  {
    key: 'scheduler/job-memory',
    title: 'Job memory',
    owner_domain: 'system',
    source_file: 'server/services/jobMemoryService.js',
    scope: 'persistent memory for recurring jobs',
  },
  {
    key: 'scheduler/scan-scheduler',
    title: 'Scan scheduler',
    owner_domain: 'discovery',
    source_file: 'server/services/scanScheduler.js',
    scope: 'cron-based scan profile execution',
  },
]

export function importSchedulerSystems(opts = {}) {
  const repoRoot = opts.repoRoot ?? process.cwd()
  const summary = {}
  const items = []
  for (const spec of SCHEDULER_SYSTEMS) {
    const { content, sourceMissing } = readSourceFile(repoRoot, spec.source_file)
    const metadata = {
      source_file: spec.source_file,
      scope: spec.scope,
      ...(sourceMissing ? { _source_missing: true } : {}),
    }
    const { definition, action } = upsertDefinition({
      key: spec.key,
      definition_type: 'governance',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: content,
      content_format: 'text',
      metadata,
      status: 'published',
    })
    tally(summary, 'scheduler_systems', action)
    items.push({ key: spec.key, action, definition_id: definition.id, source_missing: sourceMissing })
  }
  return { summary, items }
}

export const _SCHEDULER_SYSTEMS = SCHEDULER_SYSTEMS
