/**
 * @module dex/planMaterialiser
 * §04 §5 — turns a DraftPlan into ordered work_queue rows so the scheduler
 * dispatches the plan's tasks. Writes the audit trail + emits the
 * plan.materialised notification (via the audit → dispatcher hook).
 *
 * Idempotent on plan_id: a second materialise call for the same plan_id is
 * a no-op (guards against double-click on the "Approve and begin" button).
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §5
 */
import { randomUUID } from 'crypto'
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'

const VALID_ACTIONS = new Set(['approve_execute', 'approve_hold'])

/**
 * Materialise a DraftPlan into work_queue rows.
 *
 * @param {Object} plan                              DraftPlan from draftPlanBuilder
 * @param {Object} input
 * @param {'approve_execute'|'approve_hold'} input.action
 * @param {'ceo'|'dex'|'scheduler'} [input.actor]    audit actor; default 'ceo'
 * @returns {{status: string, plan_id: string, rows: number, work_queue_ids?: string[]}}
 */
export function materialisePlan(plan, { action, actor = 'ceo' } = {}) {
  if (!plan?.id) throw new Error('materialisePlan: plan.id required')
  if (!VALID_ACTIONS.has(action)) {
    throw new Error(`materialisePlan: action must be approve_execute|approve_hold (got ${action})`)
  }

  // Double-click guard — if rows already exist for this plan_id, return the
  // existing count rather than double-inserting (Risk #3).
  const existingCount = countWorkQueueForPlan(plan.id)
  if (existingCount > 0) {
    return {
      status: 'already_materialised',
      plan_id: plan.id,
      rows: existingCount,
    }
  }

  // Empty plans materialise to zero rows; audit it so the CEO sees the no-op.
  if (!Array.isArray(plan.tasks) || plan.tasks.length === 0) {
    logAudit(
      getDb(),
      'PLAN_MATERIALISED',
      'dex_plan',
      plan.id,
      plan.project_id,
      'Plan materialised with 0 tasks',
      { action, job_count: 0, rows: 0, start_at: null, plan_kind: plan.kind },
      actor,
    )
    return { status: 'materialised', plan_id: plan.id, rows: 0, work_queue_ids: [] }
  }

  // Reject plans whose scheduled_at values are already in the past (with a
  // 2-minute grace for clock skew between propose and approve). Per
  // Paul's direction (Gloworm overnight retro): no silent dispatch of
  // overdue plans — the tool wrapper surfaces the error so Dex can
  // re-propose with a fresh start_at.
  const nowMs = Date.now()
  const GRACE_MS = 2 * 60 * 1000
  const pastTask = plan.tasks.find(
    t => t.scheduled_at && new Date(t.scheduled_at).getTime() < nowMs - GRACE_MS,
  )
  if (pastTask) {
    throw Object.assign(
      new Error(`Plan has tasks scheduled in the past (task "${pastTask.title}" at ${pastTask.scheduled_at}). Re-propose with a fresh start_at.`),
      { statusCode: 400, code: 'MATERIALISE_PAST_START', firstPastTask: pastTask.task_id },
    )
  }

  const db = getDb()
  const now = new Date().toISOString()

  const insertStmt = db.prepare(`
    INSERT INTO work_queue (
      id, type, project_id, task_id, title, description,
      priority, status, schedule_type, scheduled_at, timezone,
      estimated_duration_min, budget_cap_usd, model_override,
      plan_id, plan_sequence, depends_on_job_id,
      config_json, next_run_at, created_at, updated_at, created_by
    ) VALUES (
      ?, 'task', ?, ?, ?, NULL,
      'medium', ?, ?, ?, 'Australia/Brisbane',
      ?, NULL, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?
    )
  `)

  const ids = []

  const tx = db.transaction(() => {
    plan.tasks.forEach((task, i) => {
      const id = randomUUID()
      const prevJobId = i > 0 ? ids[i - 1] : null
      const status = action === 'approve_execute' && i === 0 ? 'queued' : 'scheduled'
      const scheduleType = status === 'queued' ? 'immediate' : 'once'
      // next_run_at respects the schedule: if scheduled_at is set it is a hard
      // floor; otherwise the immediate row dispatches now and pipeline-mode
      // rows sit null until planCascade promotes them on predecessor finish.
      const nextRunAt = task.scheduled_at
        ? task.scheduled_at
        : (status === 'queued' ? now : null)
      const chosen = task.decision?.chosen ?? {}
      const configJson = JSON.stringify(buildConfig(task))
      insertStmt.run(
        id,
        plan.project_id,
        task.task_id,
        task.title,
        status,
        scheduleType,
        task.scheduled_at || null,
        task.estimated_duration_min ?? 30,
        chosen.model || null,
        plan.id,
        i,
        prevJobId,
        configJson,
        nextRunAt,
        now,
        now,
        actor,
      )
      ids.push(id)
    })
  })
  tx()

  const startAt = plan.tasks[0]?.scheduled_at ?? (action === 'approve_execute' ? now : null)
  logAudit(
    db,
    'PLAN_MATERIALISED',
    'dex_plan',
    plan.id,
    plan.project_id,
    `Plan materialised: ${ids.length} work_queue rows (${action})`,
    {
      action,
      job_count: ids.length,
      rows: ids.length,
      start_at: startAt,
      plan_kind: plan.kind,
    },
    actor,
  )

  return {
    status: 'materialised',
    plan_id: plan.id,
    rows: ids.length,
    work_queue_ids: ids,
  }
}

/**
 * Build the config_json blob carried on each work_queue row. Stores the
 * plan-time decision so the scheduler + task runner can surface "why this
 * engine" at dispatch and show the decision in the task card without
 * re-resolving on every render.
 */
function buildConfig(task) {
  const decision = task.decision ? {
    chosen: task.decision.chosen,
    effective_floor: task.decision.effective_floor,
    signals_considered: task.decision.signals_considered,
    rationale: task.decision.rationale,
  } : null
  return {
    decision,
    estimated_cost_usd: task.estimated_cost_usd ?? null,
  }
}

function countWorkQueueForPlan(planId) {
  const row = getDb().prepare('SELECT COUNT(*) as n FROM work_queue WHERE plan_id = ?').get(planId)
  return row?.n || 0
}

export const __test__ = { buildConfig, countWorkQueueForPlan }
