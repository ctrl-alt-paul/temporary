/**
 * @module dex/costAttributionService
 * §11 §2 — per-project cost attribution. Maintains projects.total_cost_usd
 * + cost_updated_at as a rolling denormalisation of task_run_attempts. Also
 * detects large drift between expected and actual cost per attempt.
 *
 * Hook point: attemptLifecycle.recordAttemptEnd — called once per completed
 * attempt. Non-fatal: a rollup failure never breaks the completion.
 *
 * Spec: docs/dex/phase-e/11-credits-attribution.md §2, §3
 */
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'

const DRIFT_MULTIPLIER = 2

/**
 * Add an attempt's cost_usd to the owning project's total_cost_usd rollup
 * and update cost_updated_at.
 *
 * @param {string} taskId
 * @param {number} costUsd
 * @returns {{ok: boolean, project_id?: string, total_cost_usd?: number}}
 */
export function applyCostToProject(taskId, costUsd) {
  if (!taskId || !Number.isFinite(costUsd) || costUsd <= 0) return { ok: false }
  const db = getDb()
  const row = db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(taskId)
  if (!row?.project_id) return { ok: false }

  db.prepare(`
    UPDATE projects
      SET total_cost_usd = COALESCE(total_cost_usd, 0) + ?,
          cost_updated_at = datetime('now')
      WHERE id = ?
  `).run(costUsd, row.project_id)

  const updated = db.prepare('SELECT total_cost_usd FROM projects WHERE id = ?').get(row.project_id)
  return { ok: true, project_id: row.project_id, total_cost_usd: updated?.total_cost_usd ?? costUsd }
}

/**
 * Detect drift between the plan-time expected cost on the decision record
 * and the observed cost on the attempt. When the actual is ≥ DRIFT_MULTIPLIER
 * times the expected (and expected > 0), emit COST_DRIFT.
 *
 * @param {string} attemptId
 * @returns {{ok: boolean, drift?: boolean, expected?: number, actual?: number}}
 */
export function checkCostDrift(attemptId) {
  if (!attemptId) return { ok: false }
  const db = getDb()
  const row = db.prepare(`
    SELECT a.id, a.cost_usd, a.decision_json, a.task_id, t.project_id, t.title
    FROM task_run_attempts a
    LEFT JOIN tasks t ON t.id = a.task_id
    WHERE a.id = ?
  `).get(attemptId)
  if (!row) return { ok: false }

  const actual = Number(row.cost_usd || 0)
  let expected = null
  try {
    const decision = row.decision_json ? JSON.parse(row.decision_json) : null
    expected = Number(decision?.chosen?.expected_cost_usd ?? NaN)
  } catch { /* malformed decision_json — treat as missing */ }

  if (!Number.isFinite(expected) || expected <= 0) {
    return { ok: true, drift: false, expected: null, actual }
  }

  const ratio = actual / expected
  if (ratio < DRIFT_MULTIPLIER) {
    return { ok: true, drift: false, expected, actual, ratio }
  }

  logAudit(
    db,
    'COST_DRIFT',
    'task_run_attempt',
    attemptId,
    row.project_id || null,
    `Cost drift: task "${row.title || row.task_id}" ran $${actual.toFixed(2)} vs expected $${expected.toFixed(2)} (${ratio.toFixed(1)}×)`,
    {
      task_id: row.task_id,
      task_title: row.title,
      expected_cost_usd: expected,
      actual_cost_usd: actual,
      ratio: Number(ratio.toFixed(2)),
    },
    'dex',
  )

  return { ok: true, drift: true, expected, actual, ratio }
}

/**
 * Query helper — total cost + updated_at for a project.
 *
 * @param {string} projectId
 * @returns {{total_cost_usd: number, cost_updated_at: string|null}|null}
 */
export function getProjectCost(projectId) {
  if (!projectId) return null
  const row = getDb().prepare(
    'SELECT total_cost_usd, cost_updated_at FROM projects WHERE id = ?',
  ).get(projectId)
  return row || null
}

/**
 * Query helper — per-stage cost rollup for a project, derived from
 * task_run_attempts joined to tasks.
 *
 * @param {string} projectId
 * @returns {Array<{stage: string, cost_usd: number, attempts: number}>}
 */
export function getStageBreakdown(projectId) {
  if (!projectId) return []
  return getDb().prepare(`
    SELECT t.stage AS stage,
           COALESCE(SUM(a.cost_usd), 0) AS cost_usd,
           COUNT(a.id) AS attempts
    FROM task_run_attempts a
    JOIN tasks t ON t.id = a.task_id
    WHERE t.project_id = ? AND a.status = 'succeeded'
    GROUP BY t.stage
    ORDER BY cost_usd DESC
  `).all(projectId) || []
}

/**
 * Hook called by recordAttemptEnd after a successful attempt. Applies the
 * project rollup and drift check in one pass; swallows errors so the
 * completion path never breaks.
 *
 * @param {string} attemptId
 * @param {string} taskId
 * @param {number} costUsd
 */
export function onAttemptCompleted(attemptId, taskId, costUsd) {
  try {
    applyCostToProject(taskId, costUsd)
  } catch (err) {
    console.warn('[cost-attrib] applyCostToProject failed:', err.message)
  }
  try {
    checkCostDrift(attemptId)
  } catch (err) {
    console.warn('[cost-attrib] checkCostDrift failed:', err.message)
  }
}
