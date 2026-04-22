/**
 * @module dex/planControlService
 * §04 §8 — pause / resume / cancel. Operates on work_queue rows created by
 * planMaterialiser (or any other source; pause/resume are project-scoped so
 * they cover ad-hoc jobs too).
 *
 * Pause semantics (§8.1): flip queued + scheduled rows to `paused`. Running
 * tasks finish; no new dispatch.
 * Resume semantics (§8.2): flip paused rows back to `scheduled` with
 * `next_run_at` set to now if overdue. Tier re-resolution happens at
 * dispatch time (the runner always re-runs the resolver under Phase E).
 * Cancel-plan (§8.3): flip all work_queue rows for a plan_id to `cancelled`.
 *
 * Drift detection on resume: if the project's live credits_state or budget
 * pressure diverges from the plan's stored snapshot, emit a PLAN_DRIFT
 * audit. The dispatcher rule posts a chat message; the CEO can then
 * repropose before the scheduler fires the task.
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §8
 */
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import * as settings from './settingsService.js'

const DEFAULT_BUFFER_MIN = 10

/**
 * Pause all queued + scheduled work_queue rows for a project.
 *
 * @param {string} projectId
 * @param {Object} [opts]
 * @param {string} [opts.reason]
 * @param {string} [opts.actor]
 * @returns {{status: 'paused', rows: number}}
 */
export function pauseProject(projectId, { reason = null, actor = 'ceo' } = {}) {
  if (!projectId) throw new Error('pauseProject: projectId required')
  const db = getDb()
  const result = db.prepare(`
    UPDATE work_queue
      SET status = 'paused',
          updated_at = datetime('now')
      WHERE project_id = ?
        AND status IN ('queued', 'scheduled')
  `).run(projectId)

  logAudit(
    db,
    'PROJECT_PAUSED',
    'project',
    projectId,
    projectId,
    `Project paused: ${result.changes} work_queue rows flipped to paused`,
    { rows: result.changes, reason },
    actor,
  )

  return { status: 'paused', rows: result.changes }
}

/**
 * Resume paused work_queue rows for a project. Updates next_run_at so the
 * scheduler picks them up as soon as possible (or at their original
 * scheduled_at if still in the future).
 *
 * @param {string} projectId
 * @param {Object} [opts]
 * @param {string} [opts.reason]
 * @param {string} [opts.actor]
 * @returns {{status: 'resumed', rows: number, drift?: string[]}}
 */
export function resumeProject(projectId, { reason = null, actor = 'ceo' } = {}) {
  if (!projectId) throw new Error('resumeProject: projectId required')
  const db = getDb()
  const now = new Date().toISOString()
  const rows = db.prepare(`
    SELECT id, scheduled_at FROM work_queue
    WHERE project_id = ? AND status = 'paused'
  `).all(projectId)

  const flipStmt = db.prepare(`
    UPDATE work_queue
      SET status = 'scheduled',
          next_run_at = ?,
          updated_at = datetime('now')
      WHERE id = ?
  `)

  db.transaction(() => {
    for (const row of rows) {
      const nextRun = selectNextRunAt(row.scheduled_at, now)
      flipStmt.run(nextRun, row.id)
    }
  })()

  const drift = detectPlanDrift(projectId)
  if (drift.length > 0) {
    logAudit(
      db,
      'PLAN_DRIFT',
      'project',
      projectId,
      projectId,
      `Plan drift detected on resume: ${drift.join(', ')}`,
      { drift },
      'dex',
    )
  }

  logAudit(
    db,
    'PROJECT_RESUMED',
    'project',
    projectId,
    projectId,
    `Project resumed: ${rows.length} work_queue rows flipped to scheduled${drift.length ? ` (drift: ${drift.join(', ')})` : ''}`,
    { rows: rows.length, reason, drift },
    actor,
  )

  return { status: 'resumed', rows: rows.length, drift }
}

/**
 * Cancel a live plan — flips all remaining (non-terminal) work_queue rows
 * for the plan_id to `cancelled`. Already-running tasks complete on their
 * own; completed/failed rows are left alone.
 *
 * @param {string} planId
 * @param {Object} [opts]
 * @param {string} [opts.reason]
 * @param {string} [opts.actor]
 * @returns {{status: 'cancelled', rows: number}}
 */
export function cancelPlan(planId, { reason = null, actor = 'ceo' } = {}) {
  if (!planId) throw new Error('cancelPlan: planId required')
  const db = getDb()
  const result = db.prepare(`
    UPDATE work_queue
      SET status = 'cancelled',
          updated_at = datetime('now')
      WHERE plan_id = ?
        AND status IN ('queued', 'scheduled', 'paused', 'paused_upstream_failed')
  `).run(planId)

  // Look up the project_id so the audit carries it (for notifications).
  const firstRow = db.prepare('SELECT project_id FROM work_queue WHERE plan_id = ? LIMIT 1').get(planId)
  const projectId = firstRow?.project_id || null

  logAudit(
    db,
    'PLAN_CANCELLED',
    'dex_plan',
    planId,
    projectId,
    `Plan cancelled: ${result.changes} rows flipped to cancelled`,
    { rows: result.changes, reason, scope: 'live' },
    actor,
  )

  return { status: 'cancelled', rows: result.changes }
}

/**
 * Reschedule a live plan — cascade shift every remaining (non-running,
 * non-terminal) work_queue row by either an absolute new start time or a
 * fixed minute delta. Running tasks are untouched; completed/failed are
 * untouched.
 *
 * @param {string} planId
 * @param {Object} input
 * @param {string} [input.newStartAt]                    ISO new start for plan_sequence=0
 * @param {number} [input.shiftMinutes]                  alternatively, shift by delta
 * @param {string} [input.reason]
 * @param {string} [input.actor]
 * @returns {{status: 'rescheduled', rows: number, new_starts: Record<string, string>}}
 */
export function reschedulePlan(planId, { newStartAt, shiftMinutes, reason = null, actor = 'ceo' } = {}) {
  if (!planId) throw new Error('reschedulePlan: planId required')
  if (newStartAt == null && shiftMinutes == null) {
    throw new Error('reschedulePlan: newStartAt or shiftMinutes required')
  }
  const db = getDb()
  const rows = db.prepare(`
    SELECT id, scheduled_at, plan_sequence FROM work_queue
    WHERE plan_id = ? AND status IN ('queued', 'scheduled', 'paused', 'paused_upstream_failed')
    ORDER BY plan_sequence ASC
  `).all(planId)

  if (rows.length === 0) {
    return { status: 'rescheduled', rows: 0, new_starts: {} }
  }

  // Enforce the 10-minute buffer so we never reschedule into the past
  // (Gloworm test — Dex silently accepted "12:35am" when wall-clock was
  // 12:40am). The buffer is a dex_setting so CEO can tune it.
  const bufferMin = Number(settings.get('min_schedule_buffer_min', DEFAULT_BUFFER_MIN)) || DEFAULT_BUFFER_MIN
  const nowMs = Date.now()
  const minStartMs = nowMs + bufferMin * 60 * 1000
  if (newStartAt != null) {
    const requestedMs = new Date(newStartAt).getTime()
    if (!Number.isFinite(requestedMs)) {
      throw Object.assign(new Error(`reschedulePlan: newStartAt "${newStartAt}" is not a valid ISO date`), { statusCode: 400, code: 'RESCHEDULE_INVALID_DATE' })
    }
    if (requestedMs < minStartMs) {
      const suggested = new Date(minStartMs).toISOString()
      throw Object.assign(
        new Error(`newStartAt "${newStartAt}" is inside the ${bufferMin}-minute buffer — earliest safe start is ${suggested}`),
        { statusCode: 400, code: 'RESCHEDULE_PAST_BUFFER', suggestedStartAt: suggested, bufferMin },
      )
    }
  }

  // Compute the delta: if newStartAt given, delta = newStartAt - first row's scheduled_at
  // (or epoch 0 if null). If shiftMinutes given, use it directly.
  let deltaMs
  if (newStartAt != null) {
    const anchor = rows[0].scheduled_at ? new Date(rows[0].scheduled_at).getTime() : new Date().getTime()
    deltaMs = new Date(newStartAt).getTime() - anchor
  } else {
    deltaMs = shiftMinutes * 60 * 1000
  }

  const updateStmt = db.prepare(`
    UPDATE work_queue
      SET scheduled_at = ?,
          next_run_at = ?,
          updated_at = datetime('now')
      WHERE id = ?
  `)

  const newStarts = {}
  db.transaction(() => {
    for (const row of rows) {
      const base = row.scheduled_at ? new Date(row.scheduled_at).getTime() : new Date().getTime()
      const shifted = new Date(base + deltaMs).toISOString()
      updateStmt.run(shifted, shifted, row.id)
      newStarts[row.id] = shifted
    }
  })()

  const firstRow = db.prepare('SELECT project_id FROM work_queue WHERE plan_id = ? LIMIT 1').get(planId)
  logAudit(
    db,
    'PLAN_RESCHEDULED',
    'dex_plan',
    planId,
    firstRow?.project_id || null,
    `Plan rescheduled: ${rows.length} rows shifted by ${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs / 60000)}m`,
    { rows: rows.length, delta_minutes: Math.round(deltaMs / 60000), new_start_at: newStartAt, reason },
    actor,
  )

  return { status: 'rescheduled', rows: rows.length, new_starts: newStarts }
}

// ─── Internals ────────────────────────────────────────────────────────────

function selectNextRunAt(originalScheduledAt, nowIso) {
  // If the original scheduled_at is in the future, keep it. If overdue or
  // null, use now.
  if (!originalScheduledAt) return nowIso
  const original = new Date(originalScheduledAt).getTime()
  const now = new Date(nowIso).getTime()
  return Number.isFinite(original) && original > now ? originalScheduledAt : nowIso
}

/**
 * Compare current credits + budget state against the plan's stored snapshot.
 * Returns a list of drift signals (empty when nothing has shifted
 * materially). Kept intentionally shallow — the ceiling is "alert CEO";
 * recalibration is a follow-on action.
 */
function detectPlanDrift(projectId) {
  const db = getDb()
  const drift = []

  // Pull the latest plan for this project (most recent dex_messages row
  // with plan_id set). Phase E will formalise a "live plan id" column on
  // projects; for now this is close enough to the spirit of the check.
  const planRow = db.prepare(`
    SELECT plan_json FROM dex_messages
    WHERE plan_id IS NOT NULL AND plan_json LIKE ?
    ORDER BY created_at DESC LIMIT 1
  `).get(`%"project_id":"${projectId}"%`)

  if (!planRow) return drift

  let plan
  try { plan = JSON.parse(planRow.plan_json) } catch { return drift }

  const plannedProviders = plan?.aggregates?.credits_required_by_provider || {}
  const creditsRow = db.prepare(`
    SELECT provider, utilization_pct, fetch_ok
    FROM credits_snapshots AS cs
    WHERE captured_at = (
      SELECT MAX(captured_at) FROM credits_snapshots WHERE provider = cs.provider
    )
  `).all()

  for (const row of creditsRow) {
    if (!row.fetch_ok) continue
    const remaining = Math.max(0, 100 - (row.utilization_pct ?? 0))
    if (plannedProviders[row.provider] != null && remaining < 10) {
      drift.push(`${row.provider} credits at ${remaining}%`)
    }
  }

  // Budget drift signal — if total_cost_usd has moved more than 20% since
  // the plan was created, flag. project.total_cost_usd is a rollup column
  // populated by §11 aggregator.
  const projectRow = db.prepare('SELECT total_cost_usd FROM projects WHERE id = ?').get(projectId)
  const planCost = plan?.aggregates?.total_cost_usd ?? 0
  if (projectRow?.total_cost_usd != null && planCost > 0) {
    const bump = (projectRow.total_cost_usd - planCost) / planCost
    if (Math.abs(bump) > 0.2) drift.push(`project spend moved ${Math.round(bump * 100)}% since plan`)
  }

  return drift
}

export const __test__ = { selectNextRunAt, detectPlanDrift }
