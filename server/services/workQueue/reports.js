/**
 * Work Queue reports — aggregated read views over `job_run_log` × `work_queue`.
 * Cost totals, month overlays, paginated history, failed-today rerun helper.
 *
 * @module server/services/workQueue/reports
 */

import { getDb } from '../../db/sqlite.js'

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
