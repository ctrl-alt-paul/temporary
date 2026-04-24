/**
 * @module dex/toolRegistry/plan
 * Phase E §04 — plan-lifecycle tools. Gives Dex-the-agent the verbs to
 * propose a plan, let the CEO decide on it, and pause / resume / cancel
 * live plans. Maps 1:1 to planService + planControlService.
 *
 * Compensating actions:
 *   propose_plan → decide_plan(cancel) — pre-materialisation cancel is a
 *     no-op for work_queue; safe compensation.
 *   decide_plan(approve_execute|approve_hold) → cancel_plan — reverses
 *     materialisation by flipping plan's work_queue rows to cancelled.
 *   decide_plan(cancel) / propose_cheapest / propose_fastest → none.
 *   pause_project → resume_project (and vice versa).
 *   cancel_plan → none (terminal).
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §10
 */
import * as planService from '../planService.js'
import * as planControl from '../planControlService.js'
import * as sessionService from '../sessionService.js'
import * as workQueueService from '../../workQueueService.js'
import * as chainFailureService from '../chainFailureService.js'

const REQUIRED_STRING = (s) => typeof s === 'string' && s.length > 0

/** Minimal plan snapshot for ledger rows. */
const snapPlan = (plan) => plan ? {
  id: plan.id,
  kind: plan.kind,
  project_id: plan.project_id,
  tasks: plan.tasks?.length ?? 0,
} : null

export const PLAN_TOOLS = [
  {
    name: 'plan_project_schedule',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Plan a project with specific scheduling — start_at, window_hours, deadline, working_hours, skip_weekends, exclude ranges, pack_mode. Produces a DraftPlan with per-task scheduled_at + block_end. Read-only; execute via decide_plan(approve_execute) or execute_plan.',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.project_id)) errors.push('project_id required')
      if (!REQUIRED_STRING(input?.start_at)) errors.push('start_at (ISO) required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => {
      const sessionId = input.session_id
        || ctx?.sessionId
        || sessionService.ensureProjectSession(input.project_id)?.id
        || sessionService.ensureGlobalSession().id
      const kind = input.kind || 'scheduled'
      const intent = input.intent || {
        intent: input.window_hours ? 'plan_over_window' : 'start_at_time',
        params: {
          project_id: input.project_id,
          start_at: input.start_at,
          window_hours: input.window_hours,
          deadline: input.deadline,
        },
      }
      return planService.createPlan({
        kind,
        projectId: input.project_id,
        intent,
        sessionId,
        ctx: {
          schedule: {
            start_at: input.start_at,
            window_hours: input.window_hours,
            deadline: input.deadline,
            working_hours: input.working_hours,
            skip_weekends: input.skip_weekends,
            exclude: input.exclude,
            pack_mode: input.pack_mode,
          },
          pinnedOverride: input.engine_pin
            ? { engine: input.engine_pin.engine, model: input.engine_pin.model }
            : undefined,
        },
        actor: ctx?.actor ?? 'dex',
      })
    },
    captureAfter: (output) => snapPlan(output),
    compensating_action: (_input, output) => output?.id
      ? { type: 'invoke_tool', tool: 'decide_plan', input: { plan_id: output.id, action: 'cancel' } }
      : { type: 'none', reason: 'plan_creation_failed' },
  },

  {
    name: 'propose_plan',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Build a DraftPlan for a project (completion/stage/scheduled/review/research/validation) and post it to the chat session for CEO approval.',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.kind)) errors.push('kind required')
      if (!input?.intent || !REQUIRED_STRING(input.intent.intent)) errors.push('intent.intent required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => {
      const sessionId = input.session_id
        || ctx?.sessionId
        || sessionService.ensureProjectSession(input.project_id ?? null)?.id
        || sessionService.ensureGlobalSession().id
      return planService.createPlan({
        kind: input.kind,
        projectId: input.project_id ?? null,
        intent: input.intent,
        sessionId,
        ctx: input.ctx ?? {},
        // Thread actor through so the PLAN_PROPOSED audit row reflects who
        // proposed (e.g. 'dex-reconcile' for L10's tick). Without this the
        // cooldown query at reconcile.js can never match its own proposals.
        actor: ctx?.actor ?? 'dex',
      })
    },
    captureAfter: (output) => snapPlan(output),
    compensating_action: (_input, output) => output?.id
      ? { type: 'invoke_tool', tool: 'decide_plan', input: { plan_id: output.id, action: 'cancel' } }
      : { type: 'none', reason: 'create_failed' },
  },

  {
    name: 'feasibility_check',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Read-only feasibility analysis for a project. Produces a DraftPlan with kind=feasibility (no approve buttons, no side effects).',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.project_id)) errors.push('project_id required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => {
      const sessionId = input.session_id
        || ctx?.sessionId
        || sessionService.ensureProjectSession(input.project_id)?.id
        || sessionService.ensureGlobalSession().id
      return planService.createPlan({
        kind: 'feasibility',
        projectId: input.project_id,
        intent: input.intent || { intent: 'feasibility_check', params: { project_id: input.project_id } },
        sessionId,
        actor: ctx?.actor ?? 'dex',
      })
    },
    captureAfter: (output) => snapPlan(output),
    compensating_action: () => ({ type: 'none', reason: 'feasibility_is_read_only' }),
  },

  {
    name: 'decide_plan',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Apply a CEO decision to a DraftPlan. Actions: approve_execute | approve_hold | propose_cheapest | propose_fastest | cancel.',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.plan_id)) errors.push('plan_id required')
      if (!REQUIRED_STRING(input?.action)) errors.push('action required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => {
      const plan = planService.getPlan(input.plan_id)
      return snapPlan(plan)
    },
    dispatch: async (input) => planService.decidePlan(input.plan_id, {
      action: input.action,
      notes: input.notes ?? null,
    }),
    captureAfter: (output) => ({
      status: output?.status,
      action: output?.action,
      plan_id: output?.plan_id,
    }),
    compensating_action: (input) => {
      if (input.action === 'approve_execute' || input.action === 'approve_hold') {
        return { type: 'invoke_tool', tool: 'cancel_plan', input: { plan_id: input.plan_id } }
      }
      return { type: 'none', reason: 'decision_is_terminal_or_reversible_by_repropose' }
    },
  },

  {
    name: 'pause_project',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Pause all queued and scheduled work_queue rows for a project. Running tasks finish on their own.',
    validateInput: (input) => ({
      ok: REQUIRED_STRING(input?.project_id),
      errors: REQUIRED_STRING(input?.project_id) ? [] : ['project_id required'],
    }),
    captureBefore: () => null,
    dispatch: async (input, ctx) => planControl.pauseProject(input.project_id, {
      reason: input.reason ?? null,
      actor: ctx?.actor ?? 'ceo',
    }),
    captureAfter: (output) => ({ status: output?.status, rows: output?.rows }),
    compensating_action: (input) => ({
      type: 'invoke_tool',
      tool: 'resume_project',
      input: { project_id: input.project_id, reason: 'compensation' },
    }),
  },

  {
    name: 'resume_project',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Resume paused work_queue rows for a project. Updates next_run_at so the scheduler picks up overdue rows immediately. Emits PLAN_DRIFT if credits or spend have moved since plan creation.',
    validateInput: (input) => ({
      ok: REQUIRED_STRING(input?.project_id),
      errors: REQUIRED_STRING(input?.project_id) ? [] : ['project_id required'],
    }),
    captureBefore: () => null,
    dispatch: async (input, ctx) => planControl.resumeProject(input.project_id, {
      reason: input.reason ?? null,
      actor: ctx?.actor ?? 'ceo',
    }),
    captureAfter: (output) => ({
      status: output?.status,
      rows: output?.rows,
      drift: output?.drift,
    }),
    compensating_action: (input) => ({
      type: 'invoke_tool',
      tool: 'pause_project',
      input: { project_id: input.project_id, reason: 'compensation' },
    }),
  },

  {
    name: 'reschedule_plan',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Cascade-shift a live plan. Either new_start_at (move first block to a new time; rest cascade) or shift_minutes (delta applied to all remaining blocks). Running + completed tasks untouched.',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.plan_id)) errors.push('plan_id required')
      if (input?.new_start_at == null && input?.shift_minutes == null) {
        errors.push('new_start_at or shift_minutes required')
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => planControl.reschedulePlan(input.plan_id, {
      newStartAt: input.new_start_at,
      shiftMinutes: input.shift_minutes,
      reason: input.reason ?? null,
      actor: ctx?.actor ?? 'ceo',
    }),
    captureAfter: (output) => ({ status: output?.status, rows: output?.rows }),
    compensating_action: (input) => {
      // If shift_minutes was provided, compensate by shifting back by the negative.
      if (input?.shift_minutes != null) {
        return {
          type: 'invoke_tool',
          tool: 'reschedule_plan',
          input: { plan_id: input.plan_id, shift_minutes: -input.shift_minutes, reason: 'compensation' },
        }
      }
      return { type: 'none', reason: 'absolute_reschedule_not_reversible_without_pre_snapshot' }
    },
  },

  {
    name: 'create_time_block',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Create a CEO-blocked calendar range. Scheduler treats type=block rows as exclusion zones — never dispatched. plan_project_schedule shifts around them.',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.start)) errors.push('start (ISO) required')
      if (!REQUIRED_STRING(input?.end)) errors.push('end (ISO) required')
      if (!REQUIRED_STRING(input?.title)) errors.push('title required')
      if (REQUIRED_STRING(input?.start) && REQUIRED_STRING(input?.end)) {
        if (new Date(input.end).getTime() <= new Date(input.start).getTime()) {
          errors.push('end must be after start')
        }
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => {
      const durationMin = Math.ceil(
        (new Date(input.end).getTime() - new Date(input.start).getTime()) / 60000,
      )
      return workQueueService.create({
        type: 'block',
        title: input.title,
        description: input.reason || null,
        schedule_type: 'once',
        scheduled_at: input.start,
        estimated_duration_min: durationMin,
        project_id: input.project_id || null,
        created_by: ctx?.actor || 'ceo',
      })
    },
    captureAfter: (output) => output ? { id: output.id, start: output.scheduled_at, title: output.title } : null,
    compensating_action: (_input, output) => output?.id
      ? { type: 'invoke_tool', tool: 'stop_job', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },

  {
    name: 'retry_failed_task',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Retry a task whose latest work_queue row failed. Omit engine + model to retry as-is; provide both to pick a different (engine, model) combo from the specialist\'s tier ladder. Sets retry_count = max_retries so a re-failure re-pauses immediately (no fresh 3-attempt budget). Resumes any paused_upstream_failed downstream rows.',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.task_id)) errors.push('task_id required')
      if ((input?.engine != null) !== (input?.model != null)) {
        errors.push('engine and model must be provided together')
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => chainFailureService.retryFailedTask(input.task_id, {
      engine: input.engine || null,
      model: input.model || null,
      actor: ctx?.actor ?? 'ceo',
    }),
    captureAfter: (output) => ({ status: output?.status, new_work_queue_id: output?.new_work_queue_id, resumed_downstream: output?.resumed_downstream }),
    compensating_action: () => ({ type: 'none', reason: 'retry_is_idempotent_noop_on_reverse' }),
  },

  {
    name: 'skip_failed_task',
    capability_group: 'planning',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Skip a task whose latest work_queue row failed. Marks tasks.status=done + status_reason=skipped_after_failure so the plan-gate check unblocks downstream. Resumes any paused_upstream_failed rows. No retry queued.',
    validateInput: (input) => ({
      ok: REQUIRED_STRING(input?.task_id),
      errors: REQUIRED_STRING(input?.task_id) ? [] : ['task_id required'],
    }),
    captureBefore: () => null,
    dispatch: async (input, ctx) => chainFailureService.skipFailedTask(input.task_id, {
      rationale: input.rationale || '',
      actor: ctx?.actor ?? 'ceo',
    }),
    captureAfter: (output) => ({ status: output?.status, resumed_downstream: output?.resumed_downstream }),
    compensating_action: () => ({ type: 'none', reason: 'skip_is_terminal_for_the_task' }),
  },

  {
    name: 'cancel_plan',
    capability_group: 'planning',
    danger_zone: true,
    requires_approval_in: ['autonomous', 'continuous'],
    severity: 'warn',
    description: 'Cancel a live plan: flips all non-terminal (queued/scheduled/paused/paused_upstream_failed) work_queue rows for plan_id to cancelled. Terminal — cannot be resumed.',
    validateInput: (input) => ({
      ok: REQUIRED_STRING(input?.plan_id),
      errors: REQUIRED_STRING(input?.plan_id) ? [] : ['plan_id required'],
    }),
    captureBefore: () => null,
    dispatch: async (input, ctx) => planControl.cancelPlan(input.plan_id, {
      reason: input.reason ?? null,
      actor: ctx?.actor ?? 'ceo',
    }),
    captureAfter: (output) => ({ status: output?.status, rows: output?.rows }),
    compensating_action: () => ({ type: 'none', reason: 'cancel_is_terminal' }),
  },
]
