/**
 * @module dex/toolRegistry/task
 * Task-group tools. Each entry is a Tool per the shape in 08c §5.
 * Spec: docs/dex/04-tools-and-ledger.md §2.1, docs/dex/08c-ledger-wrapper.md §5
 */
import * as taskService from '../../taskService.js'
import * as taskRunner from '../../taskRunnerService.js'

const REQUIRED_STRING = (x) => typeof x === 'string' && x.length > 0

/** Utility to clone only fields we want in a before-snapshot */
function snapshotTaskFields(task) {
  if (!task) return null
  const pick = ['id','project_id','department_id','title','description','stage','status','priority',
    'task_type','depends_on','sort_order','engine_override','model_override','status_reason','qa_round']
  const out = {}
  for (const k of pick) out[k] = task[k]
  return out
}

export const TASK_TOOLS = [
  {
    name: 'create_task',
    capability_group: 'task',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Create a new task in a project pipeline',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.project_id)) errors.push('project_id required')
      if (!REQUIRED_STRING(input?.title)) errors.push('title required')
      if (!REQUIRED_STRING(input?.stage)) errors.push('stage required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input) => taskService.createTask(input),
    captureAfter: (output) => snapshotTaskFields(output),
    compensating_action: (_input, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_task', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },

  {
    name: 'update_task',
    capability_group: 'task',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Update editable fields on a queued task',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.id)) errors.push('id required')
      if (!input || typeof input !== 'object' || Object.keys(input).length < 2) {
        errors.push('at least one field besides id required')
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => snapshotTaskFields(taskService.getTask(input.id)),
    dispatch: async (input) => {
      const { id, ...updates } = input
      return taskService.updateTask(id, updates)
    },
    captureAfter: (output) => snapshotTaskFields(output),
    compensating_action: (_input, _output, before) => before
      ? { type: 'invoke_tool', tool: 'update_task', input: { id: before.id, ...pickEditable(before) } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },

  {
    name: 'delete_task',
    capability_group: 'task',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'danger',
    description: 'Hard-delete a queued task (Danger Zone — no revert)',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.id)) errors.push('id required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => snapshotTaskFields(taskService.getTask(input.id)),
    dispatch: async (input) => { taskService.deleteTask(input.id); return { id: input.id, deleted: true } },
    captureAfter: (_output) => null,
    // Delete is hard; taskService only allows deleting queued tasks. Revert
    // recipe re-creates from before_snapshot — works because the task had to
    // be queued to delete, so create_task can recreate it with the same fields.
    compensating_action: (_input, _output, before) => before
      ? {
          type: 'invoke_tool',
          tool: 'create_task',
          input: pickEditable(before),
          note: 'recreated from pre-delete snapshot; new id assigned',
        }
      : { type: 'none', reason: 'no_before_snapshot' },
  },

  {
    name: 'transition_task',
    capability_group: 'task',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Transition a task to a new status (respects VALID_TRANSITIONS)',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.id)) errors.push('id required')
      if (!REQUIRED_STRING(input?.to_status)) errors.push('to_status required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => {
      const t = taskService.getTask(input.id)
      return t ? { id: t.id, status: t.status, status_reason: t.status_reason } : null
    },
    dispatch: async (input) => taskService.transitionTask(input.id, input.to_status),
    captureAfter: (output) => output ? { id: output.id, status: output.status } : null,
    compensating_action: (_input, _output, before) => before
      ? { type: 'invoke_tool', tool: 'transition_task', input: { id: before.id, to_status: before.status } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },

  {
    name: 'run_task',
    capability_group: 'task',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Execute a task end-to-end via taskRunnerService (dispatches to CLI or OC gateway, validates deliverables, retries on failure)',
    validateInput: (input) => ({
      ok: REQUIRED_STRING(input?.id),
      errors: REQUIRED_STRING(input?.id) ? [] : ['id required'],
    }),
    captureBefore: (input) => {
      const t = taskService.getTask(input.id)
      return t ? { id: t.id, status: t.status } : null
    },
    // Real execution — dispatches to taskRunnerService.runTask() which sends
    // the prompt to the appropriate engine, streams SSE, validates markers,
    // captures deliverables, handles retries. The previous implementation
    // called taskService.startTask() which only flipped status='in_progress'
    // without triggering execution (defect found during Phase B.2 audit).
    // Dex-initiated task execution always runs in orchestrated mode so the
    // Phase E tier resolver + decision record fire. Callers can still pass
    // `options.pinned_override` via `input.options` for CEO-pinned engines.
    dispatch: async (input) => taskRunner.runTask(input.id, {
      mode: 'orchestrated',
      caller: 'dex',
      ...(input.options || {}),
    }),
    captureAfter: (output, input) => ({ id: output?.id ?? input?.id, status: output?.status }),
    compensating_action: (input) => input?.id
      ? { type: 'invoke_tool', tool: 'abort_task', input: { id: input.id } }
      : { type: 'none', reason: 'no_task_id' },
  },

  {
    name: 'abort_task',
    capability_group: 'task',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'warn',
    description: 'Abort a running task (kills the CLI spawn or cancels the OC stream)',
    validateInput: (input) => ({
      ok: REQUIRED_STRING(input?.id),
      errors: REQUIRED_STRING(input?.id) ? [] : ['id required'],
    }),
    captureBefore: (input) => {
      const t = taskService.getTask(input.id)
      return t ? { id: t.id, status: t.status } : null
    },
    // Real abort — taskRunner.abortTask kills the spawn/stream and marks the task blocked.
    dispatch: async (input) => taskRunner.abortTask(input.id),
    captureAfter: (output, input) => ({ id: input?.id, aborted: !!output }),
    compensating_action: () => ({ type: 'none', reason: 'abort_is_one_way' }),
  },
]

function pickEditable(task) {
  const {
    project_id, department_id, title, description, stage, priority, token_estimate,
    task_type, depends_on, sort_order, engine_override, model_override,
  } = task
  const out = { title, stage }
  if (project_id) out.project_id = project_id
  if (department_id) out.department_id = department_id
  if (description) out.description = description
  if (priority) out.priority = priority
  if (token_estimate) out.token_estimate = token_estimate
  if (task_type) out.task_type = task_type
  if (depends_on) out.depends_on = typeof depends_on === 'string' ? safeParseArr(depends_on) : depends_on
  if (sort_order != null) out.sort_order = sort_order
  if (engine_override) out.engine_override = engine_override
  if (model_override) out.model_override = model_override
  return out
}

function safeParseArr(s) {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v : null } catch { return null }
}
