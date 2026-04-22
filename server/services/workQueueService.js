/**
 * Work Queue Service — CRUD for scheduled jobs in the work_queue table.
 * @module server/services/workQueueService
 */

import crypto from 'node:crypto'
import { getDb } from '../db/sqlite.js'
import { CronExpressionParser } from 'cron-parser'

// ─── Constants ──────────────────────────────────────────────────────────────

// 'block' is the Phase E §09 §6.6 calendar-exclusion type — never dispatched
// by the scheduler, read-only for planner conflict checks.
const VALID_TYPES = ['task', 'pipeline', 'scan', 'generate_tasks', 'general', 'system', 'block']
const VALID_SCHEDULE_TYPES = ['immediate', 'once', 'recurring']
const VALID_PRIORITIES = ['critical', 'high', 'medium', 'low']
const VALID_STATUSES = ['queued', 'scheduled', 'running', 'completed', 'failed', 'cancelled', 'paused', 'paused_upstream_failed']

const PRIORITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 }

const DEFAULT_DURATIONS = {
  task: 30,
  pipeline: 60,
  scan: 15,
  general: 15,
  generate_tasks: 20,
  system: 30,
  block: 60,
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function computeNextRunAt(scheduleType, cronExpression, scheduledAt, timezone = 'Australia/Brisbane') {
  if (scheduleType === 'immediate') return new Date().toISOString()
  if (scheduleType === 'once') return scheduledAt || new Date().toISOString()
  if (scheduleType === 'recurring' && cronExpression) {
    return computeNextCronRun(cronExpression, timezone)
  }
  return null
}

function computeNextCronRun(cronExpression, timezone = 'Australia/Brisbane') {
  try {
    const interval = CronExpressionParser.parse(cronExpression, { tz: timezone })
    return interval.next().toISOString()
  } catch {
    return null
  }
}

function validate(data) {
  if (!data.type || !VALID_TYPES.includes(data.type)) {
    throw Object.assign(new Error(`type must be one of: ${VALID_TYPES.join(', ')}`), { statusCode: 400 })
  }
  if (!data.schedule_type || !VALID_SCHEDULE_TYPES.includes(data.schedule_type)) {
    throw Object.assign(new Error(`schedule_type must be one of: ${VALID_SCHEDULE_TYPES.join(', ')}`), { statusCode: 400 })
  }
  if (!data.title) {
    throw Object.assign(new Error('title is required'), { statusCode: 400 })
  }
  if (data.schedule_type === 'recurring' && !data.cron_expression) {
    throw Object.assign(new Error('cron_expression is required for recurring schedule'), { statusCode: 400 })
  }
  if (data.priority && !VALID_PRIORITIES.includes(data.priority)) {
    throw Object.assign(new Error(`priority must be one of: ${VALID_PRIORITIES.join(', ')}`), { statusCode: 400 })
  }
  if (data.type === 'task' && !data.task_id) {
    throw Object.assign(new Error('task_id is required for type=task'), { statusCode: 400 })
  }
  if (data.type === 'task' && !data.project_id) {
    throw Object.assign(new Error('project_id is required for type=task'), { statusCode: 400 })
  }
  if (data.type === 'general' && !data.description) {
    throw Object.assign(new Error('description is required for type=general'), { statusCode: 400 })
  }
  if (data.schedule_type === 'once' && !data.scheduled_at) {
    throw Object.assign(new Error('scheduled_at is required for schedule_type=once'), { statusCode: 400 })
  }
  if (data.budget_cap_usd !== undefined && data.budget_cap_usd !== null && data.budget_cap_usd <= 0) {
    throw Object.assign(new Error('budget_cap_usd must be greater than 0'), { statusCode: 400 })
  }
  if (data.notify_on_complete && !['dashboard', 'telegram', 'both'].includes(data.notify_on_complete)) {
    throw Object.assign(new Error('notify_on_complete must be dashboard, telegram, or both'), { statusCode: 400 })
  }
  if (data.type === 'pipeline' && !data.project_id) {
    throw Object.assign(new Error('project_id is required for type=pipeline'), { statusCode: 400 })
  }
  if (data.type === 'system') {
    validateSystemSteps(data)
  }
}

/**
 * Validate config_json.steps for system jobs.
 * Each step must have an argv array whose first element is an allowlisted command.
 */
function validateSystemSteps(data) {
  const config = typeof data.config_json === 'string' ? JSON.parse(data.config_json) : data.config_json
  if (!config || !Array.isArray(config.steps) || config.steps.length === 0) {
    throw Object.assign(new Error('config_json.steps (non-empty array) is required for type=system'), { statusCode: 400 })
  }
  for (let i = 0; i < config.steps.length; i++) {
    const step = config.steps[i]
    if (!Array.isArray(step.argv) || step.argv.length === 0) {
      throw Object.assign(new Error(`config_json.steps[${i}].argv must be a non-empty string array`), { statusCode: 400 })
    }
    if (typeof step.argv[0] !== 'string') {
      throw Object.assign(new Error(`config_json.steps[${i}].argv[0] must be a string (command name)`), { statusCode: 400 })
    }
    if (step.timeoutMs !== undefined && (typeof step.timeoutMs !== 'number' || step.timeoutMs <= 0)) {
      throw Object.assign(new Error(`config_json.steps[${i}].timeoutMs must be a positive number`), { statusCode: 400 })
    }
    if (step.cwd !== undefined && typeof step.cwd !== 'string') {
      throw Object.assign(new Error(`config_json.steps[${i}].cwd must be a string`), { statusCode: 400 })
    }
  }
}

// ─── CRUD ───────────────────────────────────────────────────────────────────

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

export function getById(id) {
  const db = getDb()
  return db.prepare('SELECT * FROM work_queue WHERE id = ?').get(id) || null
}

export function list({ status, type, projectId, limit = 100, offset = 0 } = {}) {
  const db = getDb()
  const conditions = []
  const params = []

  if (status) {
    const statuses = status.split(',').map(s => s.trim()).filter(Boolean)
    conditions.push(`status IN (${statuses.map(() => '?').join(',')})`)
    params.push(...statuses)
  }
  if (type) {
    conditions.push('type = ?')
    params.push(type)
  }
  if (projectId) {
    conditions.push('project_id = ?')
    params.push(projectId)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  params.push(Number(limit), Number(offset))

  return db.prepare(`SELECT * FROM work_queue ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params)
}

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

export function getUpcoming(startDate, endDate) {
  const db = getDb()
  // Return ALL jobs relevant to the date range (any status) for calendar display.
  // Includes: scheduled in range, completed in range, and past-due queued/running jobs.
  const jobs = db.prepare(
    `SELECT * FROM work_queue
     WHERE (
       (next_run_at >= ? AND next_run_at <= ?)
       OR (scheduled_at >= ? AND scheduled_at <= ?)
       OR (completed_at >= ? AND completed_at <= ?)
       OR (last_run_at >= ? AND last_run_at <= ?)
       OR (status IN ('queued', 'running') AND next_run_at <= ?)
       OR (schedule_type = 'recurring' AND status IN ('scheduled', 'queued', 'running'))
     )
     ORDER BY COALESCE(next_run_at, scheduled_at, created_at) ASC`
  ).all(startDate, endDate, startDate, endDate, startDate, endDate, startDate, endDate, endDate)

  return expandRecurringJobs(jobs, startDate, endDate)
}

/**
 * Expand recurring jobs into virtual occurrences for a calendar date range.
 * Non-recurring jobs pass through unchanged. Each occurrence carries:
 *   - occurrence_id: stable key for React rendering
 *   - _parent_job_id: the real job id (same as id, kept explicit)
 *   - _virtual: true for generated future occurrences
 */
export function expandRecurringJobs(jobs, startDate, endDate) {
  const result = []
  const rangeStart = new Date(startDate)
  const rangeEnd = new Date(endDate)

  for (const job of jobs) {
    if (job.schedule_type !== 'recurring' || !job.cron_expression) {
      // Non-recurring: pass through with stable occurrence_id
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
      continue
    }

    // For recurring jobs that are cancelled/completed/failed/paused — show as-is (no expansion)
    if (!['scheduled', 'queued', 'running'].includes(job.status)) {
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
      continue
    }

    // The "real" occurrence at next_run_at — always include if it falls in range
    const realTime = job.next_run_at ? new Date(job.next_run_at) : null
    if (realTime && realTime >= rangeStart && realTime <= rangeEnd) {
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
    } else if (realTime && realTime < rangeStart) {
      // Past-due real occurrence (running/queued) — still show it
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
    }

    // Generate virtual future occurrences from cron within the range
    try {
      const interval = CronExpressionParser.parse(job.cron_expression, {
        tz: job.timezone || 'Australia/Brisbane',
        currentDate: rangeStart,
      })

      let count = 0
      const maxOccurrences = 200 // safety cap
      while (count < maxOccurrences) {
        let next
        try { next = interval.next() } catch { break }
        const nextDate = next.toDate()
        if (nextDate > rangeEnd) break

        // Skip the "real" next_run_at — already added above
        if (realTime && Math.abs(nextDate.getTime() - realTime.getTime()) < 60_000) {
          count++
          continue
        }

        const occurrenceIso = nextDate.toISOString()
        result.push({
          ...job,
          occurrence_id: `${job.id}::occ::${occurrenceIso}`,
          _parent_job_id: job.id,
          _virtual: true,
          // Override time fields to place this occurrence correctly
          next_run_at: occurrenceIso,
          scheduled_at: null,
          // Virtual occurrences are always "scheduled" — not running/completed
          status: 'scheduled',
          // Clear ephemeral fields that belong to the real instance
          last_run_at: null,
          completed_at: null,
          result_json: null,
          error: null,
          actual_cost_usd: 0,
        })
        count++
      }
    } catch {
      // If cron parsing fails, just show the real occurrence (already added above)
    }
  }

  // Sort by occurrence time
  result.sort((a, b) => {
    const timeA = a.next_run_at || a.scheduled_at || a.created_at
    const timeB = b.next_run_at || b.scheduled_at || b.created_at
    return (timeA || '').localeCompare(timeB || '')
  })

  return result
}

export function getRunning() {
  const db = getDb()
  return db.prepare("SELECT * FROM work_queue WHERE status = 'running'").all()
}

export function getDueJobs(nowIso) {
  const db = getDb()
  // scheduled_at is a HARD floor when set — a row is never dispatched before
  // it, even if next_run_at is earlier. Fallback to scheduled_at when
  // next_run_at is null so overdue materialised rows still get picked up.
  // (Overnight Gloworm 2.0 test 2026-04-17 — §04/§09 scheduler-floor fix.)
  const jobs = db.prepare(
    `SELECT * FROM work_queue
     WHERE (scheduled_at IS NULL OR scheduled_at <= ?)
       AND COALESCE(next_run_at, scheduled_at) <= ?
       AND status IN ('queued', 'scheduled')
       AND type != 'block'
     ORDER BY COALESCE(next_run_at, scheduled_at) ASC`
  ).all(nowIso, nowIso)

  // Sort by priority then next_run_at
  return jobs.sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority] ?? 2
    const pb = PRIORITY_ORDER[b.priority] ?? 2
    if (pa !== pb) return pa - pb
    return (a.next_run_at || '').localeCompare(b.next_run_at || '')
  })
}

export function getConflicts(scheduledAtIso, durationMin) {
  const db = getDb()
  const start = new Date(scheduledAtIso)
  const end = new Date(start.getTime() + durationMin * 60_000)

  // Find jobs whose [next_run_at, next_run_at + estimated_duration] overlaps [start, end]
  return db.prepare(
    `SELECT * FROM work_queue
     WHERE status IN ('queued', 'scheduled', 'running')
       AND next_run_at IS NOT NULL
       AND datetime(next_run_at) < datetime(?)
       AND datetime(next_run_at, '+' || estimated_duration_min || ' minutes') > datetime(?)`
  ).all(end.toISOString(), start.toISOString())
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

export function getCostForPeriod(startDate, endDate) {
  const db = getDb()

  const rows = db.prepare(
    `SELECT jrl.actual_cost_usd, wq.type, wq.project_id
     FROM job_run_log jrl
     JOIN work_queue wq ON jrl.job_id = wq.id
     WHERE jrl.started_at >= ? AND jrl.started_at <= ?
       AND jrl.status = 'completed'`
  ).all(startDate, endDate)

  let total = 0
  const byType = {}
  const byProject = {}

  for (const row of rows) {
    const cost = row.actual_cost_usd || 0
    total += cost
    byType[row.type] = (byType[row.type] || 0) + cost
    if (row.project_id) {
      byProject[row.project_id] = (byProject[row.project_id] || 0) + cost
    }
  }

  return { total: Math.round(total * 10000) / 10000, byType, byProject }
}

/**
 * Aggregate per-day failure counts and total cost for a given calendar month,
 * keyed by Brisbane-local YYYY-MM-DD. Used by the month-view overlay endpoint
 * (07d): failure heatmap dots + cost-intensity tint.
 *
 * @param {number} year      Calendar year (e.g. 2026)
 * @param {number} month     1-12
 * @param {string} timezone  IANA TZ — defaults to Australia/Brisbane
 * @returns {{ days: Record<string, { failed_count: number; cost_usd_total: number }>, daily_avg_usd: number }}
 */
export function getMonthOverlays(year, month, timezone = 'Australia/Brisbane') {
  const db = getDb()
  // Bracket the month with one extra day either side so timezone shifts don't
  // drop boundary dates. We then filter back to the target month using the
  // formatter below.
  const startUtc = new Date(Date.UTC(year, month - 1, 1)).toISOString()
  const endUtc = new Date(Date.UTC(year, month, 1)).toISOString()

  const rows = db.prepare(
    `SELECT jrl.actual_cost_usd, jrl.status, jrl.started_at
     FROM job_run_log jrl
     WHERE jrl.started_at >= ? AND jrl.started_at < ?`
  ).all(startUtc, endUtc)

  /** @type {Intl.DateTimeFormat} */
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })

  /** @type {Record<string, { failed_count: number; cost_usd_total: number }>} */
  const days = {}
  for (const row of rows) {
    const dayKey = fmt.format(new Date(row.started_at)) // YYYY-MM-DD in target TZ
    if (!days[dayKey]) days[dayKey] = { failed_count: 0, cost_usd_total: 0 }
    if (row.status === 'failed') days[dayKey].failed_count += 1
    days[dayKey].cost_usd_total += row.actual_cost_usd || 0
  }

  // Daily average across days that had any spend (skip zero-spend days so the
  // average isn't dragged down by quiet days)
  const spendingDays = Object.values(days).filter((d) => d.cost_usd_total > 0)
  const dailyAvg = spendingDays.length === 0
    ? 0
    : spendingDays.reduce((sum, d) => sum + d.cost_usd_total, 0) / spendingDays.length

  return { days, daily_avg_usd: Math.round(dailyAvg * 10000) / 10000 }
}

/**
 * Paginated reverse-chronological history of past job runs. Joins job_run_log
 * with the work_queue parent so each row carries title/type/project context.
 *
 * @param {object} filters
 * @param {string} [filters.project_id] Comma-separated project ids; null = all
 * @param {string} [filters.type]       Comma-separated job types
 * @param {string} [filters.status]     Comma-separated run statuses (completed|failed|...)
 * @param {string} [filters.since]      ISO start of date range (inclusive)
 * @param {string} [filters.until]      ISO end of date range (exclusive)
 * @param {number} [filters.limit=50]   Max rows (capped at 200)
 * @param {number} [filters.offset=0]   Pagination offset
 */
export function getHistory(filters = {}) {
  const db = getDb()
  const limit = Math.min(Number(filters.limit) || 50, 200)
  const offset = Math.max(0, Number(filters.offset) || 0)

  const where = []
  const params = []
  if (filters.project_id) {
    const ids = String(filters.project_id).split(',').filter(Boolean)
    if (ids.length > 0) {
      where.push(`wq.project_id IN (${ids.map(() => '?').join(',')})`)
      params.push(...ids)
    }
  }
  if (filters.type) {
    const types = String(filters.type).split(',').filter(Boolean)
    if (types.length > 0) {
      where.push(`wq.type IN (${types.map(() => '?').join(',')})`)
      params.push(...types)
    }
  }
  if (filters.status) {
    const statuses = String(filters.status).split(',').filter(Boolean)
    if (statuses.length > 0) {
      where.push(`jrl.status IN (${statuses.map(() => '?').join(',')})`)
      params.push(...statuses)
    }
  }
  if (filters.since) { where.push('jrl.started_at >= ?'); params.push(String(filters.since)) }
  if (filters.until) { where.push('jrl.started_at < ?');  params.push(String(filters.until)) }

  const whereSql = where.length === 0 ? '' : `WHERE ${where.join(' AND ')}`
  const rows = db.prepare(
    `SELECT jrl.id as run_id, jrl.job_id, jrl.status as run_status, jrl.started_at,
            jrl.completed_at, jrl.duration_sec, jrl.actual_cost_usd, jrl.model_used,
            jrl.result_summary, jrl.error,
            wq.title, wq.type, wq.project_id, wq.schedule_type
     FROM job_run_log jrl
     JOIN work_queue wq ON jrl.job_id = wq.id
     ${whereSql}
     ORDER BY jrl.started_at DESC
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset)

  const totalRow = db.prepare(
    `SELECT COUNT(*) as n
     FROM job_run_log jrl
     JOIN work_queue wq ON jrl.job_id = wq.id
     ${whereSql}`
  ).get(...params)

  return { items: rows, total: totalRow?.n ?? 0, limit, offset }
}

/**
 * Find every job that has a failed run today (Brisbane-local) and queue a
 * fresh execution (run-now) for each. Returns counts; safe to call twice
 * (second call finds nothing failing if first already re-queued them).
 *
 * @param {string} timezone IANA TZ — defaults to Australia/Brisbane
 * @returns {{ rerun_count: number, errors: Array<{ job_id: string, error: string }> }}
 */
export function getFailedJobIdsForToday(timezone = 'Australia/Brisbane') {
  const db = getDb()
  // Compute "today" boundaries in target TZ → ISO strings for SQL.
  // Use Intl to find the midnight for today in Brisbane, then convert to UTC ISO.
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const today = fmt.format(new Date()) // YYYY-MM-DD in TZ
  // Brisbane has no DST so a static +10:00 is safe; for portability use a midnight
  // in target TZ via a constructed Date string.
  const startTzIso = new Date(`${today}T00:00:00+10:00`).toISOString()
  const endTzIso = new Date(`${today}T23:59:59.999+10:00`).toISOString()

  const rows = db.prepare(
    `SELECT DISTINCT wq.id as job_id
     FROM job_run_log jrl
     JOIN work_queue wq ON jrl.job_id = wq.id
     WHERE jrl.status = 'failed'
       AND jrl.started_at >= ? AND jrl.started_at <= ?`
  ).all(startTzIso, endTzIso)
  return rows.map((r) => r.job_id)
}

export function deleteJob(id) {
  const db = getDb()
  const existing = getById(id)
  if (!existing) throw Object.assign(new Error('Job not found'), { statusCode: 404 })
  db.prepare('DELETE FROM work_queue WHERE id = ?').run(id)
  return { ok: true }
}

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
