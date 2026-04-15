/**
 * @module dex/toolRegistry/scheduling
 * Work-queue (job) tools. Spec 04 §2.2.
 */
import * as workQueue from '../../workQueueService.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

const snap = (job) => job ? {
  id: job.id, status: job.status, scheduled_at: job.scheduled_at,
  paused_at: job.paused_at, type: job.type, project_id: job.project_id,
} : null

export const SCHEDULING_TOOLS = [
  {
    name: 'schedule_job',
    capability_group: 'scheduling',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Create a scheduled job in work_queue (type: general|task|pipeline|scan|generate_tasks)',
    validateInput: (input) => {
      const errors = []
      if (!input?.title) errors.push('title required')
      if (!input?.type) errors.push('type required')
      if (!input?.schedule_type) errors.push('schedule_type required (once|cron|recurring)')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input) => workQueue.create(input),
    captureAfter: (output) => snap(output),
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_job', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'update_job',
    capability_group: 'scheduling',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Patch fields on a work_queue job (title, schedule, priority, budget_cap)',
    validateInput: REQ_ID,
    captureBefore: (input) => snap(workQueue.getById(input.id)),
    dispatch: async (input) => { const { id, ...patch } = input; return workQueue.update(id, patch) },
    captureAfter: (output) => snap(output),
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'update_job', input: { id: input.id, ...before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'pause_job',
    capability_group: 'scheduling',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Pause a scheduled job (skips future ticks until resumed)',
    validateInput: REQ_ID,
    captureBefore: (input) => snap(workQueue.getById(input.id)),
    dispatch: async (input) => workQueue.pause(input.id),
    captureAfter: (output) => snap(output),
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'resume_job', input: { id: input.id } }),
  },
  {
    name: 'resume_job',
    capability_group: 'scheduling',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Resume a paused scheduled job',
    validateInput: REQ_ID,
    captureBefore: (input) => snap(workQueue.getById(input.id)),
    dispatch: async (input) => workQueue.resume(input.id),
    captureAfter: (output) => snap(output),
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'pause_job', input: { id: input.id } }),
  },
  {
    name: 'stop_job',
    capability_group: 'scheduling',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Cancel a running job (equivalent to cancel)',
    validateInput: REQ_ID,
    captureBefore: (input) => snap(workQueue.getById(input.id)),
    dispatch: async (input) => workQueue.cancel(input.id),
    captureAfter: (output) => snap(output),
    compensating_action: () => ({ type: 'none', reason: 'stop_is_one_way' }),
  },
  {
    name: 'delete_job',
    capability_group: 'scheduling',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Delete a work_queue job',
    validateInput: REQ_ID,
    captureBefore: (input) => workQueue.getById(input.id),
    dispatch: async (input) => { workQueue.deleteJob(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: (_i, _o, before) => before
      ? { type: 'invoke_tool', tool: 'schedule_job', input: { ...before }, note: 'recreate from snapshot (new id)' }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
]
