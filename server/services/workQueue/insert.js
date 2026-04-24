/**
 * Work Queue insert paths — `create` single-row insert + `bulkCreate`
 * transaction wrapper.
 *
 * @module server/services/workQueue/insert
 */

import crypto from 'node:crypto'
import { getDb } from '../../db/sqlite.js'
import { DEFAULT_DURATIONS } from './constants.js'
import { computeNextRunAt } from './helpers.js'
import { validate } from './validate.js'
import { getById } from './read.js'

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
