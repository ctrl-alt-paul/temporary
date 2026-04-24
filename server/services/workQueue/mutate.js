/**
 * Work Queue mutate paths — CEO/route-driven edits to existing rows:
 * `update` (partial patch + revalidation), `cancel`, `pause`, `resume`,
 * `deleteJob`. Scheduler-driven state transitions live in ./state.js.
 *
 * @module server/services/workQueue/mutate
 */

import { getDb } from '../../db/sqlite.js'
import { computeNextRunAt, computeNextCronRun } from './helpers.js'
import { validate } from './validate.js'
import { getById } from './read.js'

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
