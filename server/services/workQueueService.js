/**
 * Work Queue Service — CRUD for scheduled jobs in the work_queue table.
 *
 * Intermediate state (M6 commit 1 of 2). The read/reports/validate/helpers/
 * constants leaves have moved to server/services/workQueue/. The remaining
 * insert/mutate/state functions still live here and will migrate in commit 2.
 *
 * @module server/services/workQueueService
 */

import crypto from 'node:crypto'
import { getDb } from '../db/sqlite.js'
import { DEFAULT_DURATIONS } from './workQueue/constants.js'
import { computeNextRunAt, computeNextCronRun } from './workQueue/helpers.js'
import { validate } from './workQueue/validate.js'
import { getById } from './workQueue/read.js'

// ─── Re-exports — read paths + reports ──────────────────────────────────────

export {
  getById,
  list,
  getUpcoming,
  expandRecurringJobs,
  getRunning,
  getDueJobs,
  getConflicts,
} from './workQueue/read.js'

export {
  getCostForPeriod,
  getMonthOverlays,
  getHistory,
  getFailedJobIdsForToday,
} from './workQueue/reports.js'

// ─── Insert ─────────────────────────────────────────────────────────────────

export function create(data) {
  validate(data)
  const db = getDb()
  const id = crypto.randomUUID()
  const now = new Date().toISOString()

  const estimatedDuration = data.estimated_duration_min ?? DEFAULT_DURATIONS[data.type] ?? 30
  const nextRunAt = computeNextRunAt(data.schedule_type, data.cron_expression, data.scheduled_at, data.timezone)
  const status = data.schedule_type === 'immediate' ? 'queued' : 'scheduled'

  const configJson = data.config_json
    ? (typeof data.config_json === 'string' ? data.config_json : JSON.stringify(data.config_json))
    : null

  db.prepare(`
    INSERT INTO work_queue (
      id, type, project_id, task_id, title, description,
      priority, status, schedule_type, cron_expression, scheduled_at, timezone,
      estimated_duration_min, budget_cap_usd, model_override,
      notify_on_complete, notify_summary, config_json,
      max_retries, next_run_at, created_at, updated_at, created_by
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?
    )
  `).run(
    id, data.type, data.project_id || null, data.task_id || null, data.title, data.description || null,
    data.priority || 'medium', status, data.schedule_type, data.cron_expression || null, data.scheduled_at || null, data.timezone || 'Australia/Brisbane',
    estimatedDuration, data.budget_cap_usd ?? null, data.model_override || null,
    data.notify_on_complete || null, data.notify_summary || null, configJson,
    data.max_retries ?? 3, nextRunAt, now, now, data.created_by || 'ceo'
  )

  return getById(id)
}

export function bulkCreate(jobsArray) {
  const db = getDb()
  const results = []
  const transaction = db.transaction(() => {
    for (const data of jobsArray) {
      results.push(create(data))
    }
  })
  transaction()
  return results
}

// ─── Mutate ─────────────────────────────────────────────────────────────────

export function update(id, data) {
  const db = getDb()
  const existing = getById(id)
  if (!existing) throw Object.assign(new Error('Job not found'), { statusCode: 404 })

  const fields = []
  const params = []

  const allowedFields = [
    'title', 'description', 'priority', 'schedule_type', 'cron_expression',
    'scheduled_at', 'timezone', 'estimated_duration_min', 'budget_cap_usd',
    'model_override', 'notify_on_complete', 'notify_summary', 'config_json', 'max_retries',
  ]

  for (const key of allowedFields) {
    if (data[key] !== undefined) {
      let val = data[key]
      if (key === 'config_json' && typeof val === 'object') val = JSON.stringify(val)
      fields.push(`${key} = ?`)
      params.push(val)
    }
  }

  if (fields.length === 0) return existing

  // Build a merged view of existing + incoming patch for revalidation.
  // Parse existing config_json back to object so validateSystemSteps can inspect it.
  const existingConfig = existing.config_json ? JSON.parse(existing.config_json) : null
  const incomingConfig = data.config_json !== undefined
    ? (typeof data.config_json === 'string' ? JSON.parse(data.config_json) : data.config_json)
    : undefined
  const merged = {
    type: data.type ?? existing.type,
    title: data.title ?? existing.title,
    description: data.description ?? existing.description,
    schedule_type: data.schedule_type ?? existing.schedule_type,
    cron_expression: data.cron_expression !== undefined ? data.cron_expression : existing.cron_expression,
    scheduled_at: data.scheduled_at !== undefined ? data.scheduled_at : existing.scheduled_at,
    priority: data.priority ?? existing.priority,
    task_id: data.task_id ?? existing.task_id,
    project_id: data.project_id ?? existing.project_id,
    budget_cap_usd: data.budget_cap_usd !== undefined ? data.budget_cap_usd : existing.budget_cap_usd,
    notify_on_complete: data.notify_on_complete !== undefined ? data.notify_on_complete : existing.notify_on_complete,
    config_json: incomingConfig !== undefined ? incomingConfig : existingConfig,
  }
  validate(merged)

  // Recompute next_run_at if schedule changed
  const scheduleType = data.schedule_type || existing.schedule_type
  const cronExpr = data.cron_expression !== undefined ? data.cron_expression : existing.cron_expression
  const scheduledAt = data.scheduled_at !== undefined ? data.scheduled_at : existing.scheduled_at
  const tz = data.timezone || existing.timezone

  if (data.schedule_type || data.cron_expression || data.scheduled_at) {
    const nextRun = computeNextRunAt(scheduleType, cronExpr, scheduledAt, tz)
    fields.push('next_run_at = ?')
    params.push(nextRun)

    // Reset status when rescheduling a completed/failed/cancelled job
    if (['completed', 'failed', 'cancelled'].includes(existing.status)) {
      fields.push('status = ?')
      params.push(scheduleType === 'immediate' ? 'queued' : 'scheduled')
      fields.push('error = NULL')
      fields.push('retry_count = 0')
      fields.push('completed_at = NULL')
      fields.push('actual_cost_usd = 0')
    }
  }

  fields.push("updated_at = datetime('now')")
  params.push(id)

  db.prepare(`UPDATE work_queue SET ${fields.join(', ')} WHERE id = ?`).run(...params)
  return getById(id)
}

export function cancel(id) {
  const db = getDb()
  const existing = getById(id)
  if (!existing) throw Object.assign(new Error('Job not found'), { statusCode: 404 })
  db.prepare("UPDATE work_queue SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(id)
  return getById(id)
}

export function pause(id) {
  const db = getDb()
  const existing = getById(id)
  if (!existing) throw Object.assign(new Error('Job not found'), { statusCode: 404 })
  db.prepare("UPDATE work_queue SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(id)
  return getById(id)
}

export function resume(id) {
  const db = getDb()
  const existing = getById(id)
  if (!existing) throw Object.assign(new Error('Job not found'), { statusCode: 404 })

  const nextRun = existing.cron_expression
    ? computeNextCronRun(existing.cron_expression, existing.timezone)
    : existing.scheduled_at || new Date().toISOString()

  db.prepare("UPDATE work_queue SET status = 'scheduled', next_run_at = ?, updated_at = datetime('now') WHERE id = ?").run(nextRun, id)
  return getById(id)
}

export function deleteJob(id) {
  const db = getDb()
  const existing = getById(id)
  if (!existing) throw Object.assign(new Error('Job not found'), { statusCode: 404 })
  db.prepare('DELETE FROM work_queue WHERE id = ?').run(id)
  return { ok: true }
}

// ─── State transitions (run lifecycle) ──────────────────────────────────────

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
  import('./dex/planCascadeService.js')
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
      // planCascadeService import in markCompleted below).
      import('./dex/chainFailureService.js')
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
