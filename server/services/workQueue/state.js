/**
 * Work Queue state transitions — scheduler-driven run-lifecycle hooks:
 * `markRunning`, `markCompleted`, `markFailed`, `syncFailedRowsForTask`,
 * `incrementRetry`, `scheduleNextRun`. Called from scheduler/dispatch.js;
 * not user-facing.
 *
 * `markCompleted` fires the plan-cascade shift; `markFailed` runs the
 * upstream-failure cascade inside a transaction and emits
 * PLAN_CHAIN_PAUSED. Both use lazy dynamic imports for cascade/chain
 * services — kept as defensive cycle-breakers.
 *
 * @module server/services/workQueue/state
 */

import { getDb } from '../../db/sqlite.js'
import { computeNextCronRun } from './helpers.js'
import { getById } from './read.js'

export function markRunning(id) {
  const db = getDb()
  db.prepare("UPDATE work_queue SET status = 'running', last_run_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(id)
}

export function markCompleted(id, resultJson) {
  const db = getDb()
  const result = resultJson ? (typeof resultJson === 'string' ? resultJson : JSON.stringify(resultJson)) : null
  db.prepare("UPDATE work_queue SET status = 'completed', completed_at = datetime('now'), result_json = ?, updated_at = datetime('now') WHERE id = ?").run(result, id)

  // Phase E §09 §8 — cascade shift the rest of the plan if this row
  // drifted from its planned block_end. Non-fatal: a cascade failure
  // must never break the completion.
  import('../dex/planCascadeService.js')
    .then(m => { try { m.handleJobCompletion(id) } catch (e) { console.warn('[WQ] cascade shift failed:', e.message) } })
    .catch(() => { /* module not loaded during early startup */ })
}

export function markFailed(id, error) {
  const db = getDb()
  const tx = db.transaction(() => {
    // Legacy behaviour: mark the row failed.
    db.prepare("UPDATE work_queue SET status = 'failed', error = ?, updated_at = datetime('now') WHERE id = ?").run(error, id)

    // Phase 3b — upstream-failure cascade. Pause any downstream rows in the
    // same plan so the chain stops until CEO decides retry / skip / cancel.
    // planCascadeService.promoteNextPipelineRow only fires on success, so
    // without this, downstream rows would sit with scheduled_at/next_run_at
    // null and be invisible to getDueJobs forever.
    const failedRow = db.prepare(
      'SELECT plan_id, plan_sequence, project_id, task_id FROM work_queue WHERE id = ?',
    ).get(id)
    if (failedRow?.plan_id) {
      const pausedCount = db.prepare(`
        UPDATE work_queue
           SET status = 'paused_upstream_failed', updated_at = datetime('now')
         WHERE plan_id = ?
           AND plan_sequence > ?
           AND status IN ('queued', 'scheduled')
      `).run(failedRow.plan_id, failedRow.plan_sequence ?? -1).changes

      // Always emit PLAN_CHAIN_PAUSED when the failed row belongs to a plan —
      // even when pausedCount=0 (last row of a plan failed; no downstream).
      // CEO still needs the notification. Lazy import to avoid a circular
      // dependency with the chainFailureService (same pattern as the
      // planCascadeService import in markCompleted above).
      import('../dex/chainFailureService.js')
        .then(m => {
          try {
            m.emitChainPaused({
              failedRowId: id,
              failedTaskId: failedRow.task_id,
              projectId: failedRow.project_id,
              planId: failedRow.plan_id,
              lastError: error,
              pausedCount,
            })
          } catch (e) {
            console.warn('[WQ] chain pause emit failed:', e.message)
          }
        })
        .catch(() => { /* module not loaded during early startup */ })
    }
  })
  tx()
}

/**
 * On task success, flip any prior work_queue rows for the same task_id from
 * 'failed' to 'completed' (concern #002 — retry hygiene). Returns rows updated.
 */
export function syncFailedRowsForTask(taskId, excludeJobId) {
  if (!taskId) return 0
  const db = getDb()
  const res = db.prepare(
    `UPDATE work_queue
        SET status = 'completed',
            updated_at = datetime('now')
      WHERE task_id = ?
        AND status = 'failed'
        AND id != ?`,
  ).run(taskId, excludeJobId || '')
  return res.changes
}

export function incrementRetry(id) {
  const db = getDb()
  db.prepare("UPDATE work_queue SET retry_count = retry_count + 1, updated_at = datetime('now') WHERE id = ?").run(id)
}

export function scheduleNextRun(id) {
  const db = getDb()
  const job = getById(id)
  if (!job || job.schedule_type !== 'recurring' || !job.cron_expression) return

  const nextRun = computeNextCronRun(job.cron_expression, job.timezone)
  if (nextRun) {
    db.prepare("UPDATE work_queue SET status = 'scheduled', next_run_at = ?, updated_at = datetime('now') WHERE id = ?").run(nextRun, id)
  }
}
