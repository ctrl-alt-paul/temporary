// Activity feed — paginated, filterable cross-project event stream.
// Reads from audit_log, joins to projects for project_name, enriches task
// events with cost/duration from task_run_attempts. Used by both the
// standalone /activity page (07e) and (in Phase B) the Dex HQ Activity tab.

import { getDb } from '../db/sqlite.js'

/**
 * Fetch paginated activity items.
 *
 * @param {object} filters
 * @param {string|string[]} [filters.project_id]   Filter to specific projects (comma-sep or array)
 * @param {string|string[]} [filters.entity_type]  Filter by audit_log.entity_type
 * @param {string|string[]} [filters.event_type]   Filter by audit_log.event_type (exact match)
 * @param {string} [filters.before]                ISO cursor — return rows older than this (pagination)
 * @param {string} [filters.since]                 ISO cursor — return rows newer than this (polling)
 * @param {number} [filters.limit=50]              Max items (capped at 200)
 * @returns {{ items: ActivityItem[], next_cursor: string | null }}
 */
export function getActivityFeed(filters = {}) {
  const db = getDb()
  const limit = Math.min(Number(filters.limit) || 50, 200)

  const where = []
  const params = []

  /** Helper to push an IN-clause from a comma-separated value or array. */
  const pushIn = (col, value) => {
    if (!value) return
    const list = Array.isArray(value) ? value : String(value).split(',').filter(Boolean)
    if (list.length === 0) return
    where.push(`${col} IN (${list.map(() => '?').join(',')})`)
    params.push(...list)
  }

  pushIn('al.project_id', filters.project_id)
  pushIn('al.entity_type', filters.entity_type)
  pushIn('al.event_type', filters.event_type)

  if (filters.before) { where.push('al.created_at < ?'); params.push(String(filters.before)) }
  if (filters.since)  { where.push('al.created_at > ?'); params.push(String(filters.since)) }

  const whereSql = where.length === 0 ? '' : `WHERE ${where.join(' AND ')}`

  // Join projects for project_name. Tasks join task_run_attempts for cost/duration enrichment.
  const rows = db.prepare(
    `SELECT
       al.id, al.event_type, al.entity_type, al.entity_id, al.project_id,
       al.message, al.metadata_json, al.created_at,
       p.name as project_name,
       (SELECT tra.cost_usd FROM task_run_attempts tra
         WHERE tra.task_id = al.entity_id AND al.entity_type = 'task'
         ORDER BY tra.attempt DESC LIMIT 1) as task_cost_usd,
       (SELECT CAST((julianday(tra.completed_at) - julianday(tra.started_at)) * 86400 AS INTEGER)
          FROM task_run_attempts tra
         WHERE tra.task_id = al.entity_id AND al.entity_type = 'task'
           AND tra.completed_at IS NOT NULL
         ORDER BY tra.attempt DESC LIMIT 1) as task_duration_sec
     FROM audit_log al
     LEFT JOIN projects p ON al.project_id = p.id
     ${whereSql}
     ORDER BY al.created_at DESC, al.id DESC
     LIMIT ?`
  ).all(...params, limit)

  /** Shape rows into the response items + compute next_cursor */
  const items = rows.map((r) => {
    let metadata = null
    if (r.metadata_json) {
      try { metadata = JSON.parse(r.metadata_json) } catch { /* leave null */ }
    }
    return {
      id: r.id,
      timestamp: r.created_at,
      event_type: r.event_type,
      entity_type: r.entity_type,
      entity_id: r.entity_id,
      project_id: r.project_id,
      project_name: r.project_name ?? null,
      message: r.message,
      metadata,
      duration_sec: r.task_duration_sec ?? null,
      cost_usd: r.task_cost_usd ?? null,
      // Phase A: actor + tool_name not yet on audit_log (spec 04 migration).
      // Returning null keeps the response shape stable for Phase B.
      actor: null,
      tool_name: null,
    }
  })

  // Cursor for older-than-this page = oldest timestamp returned. Null when fewer
  // than `limit` items returned (we've hit the end).
  const next_cursor = items.length === limit && items.length > 0
    ? items[items.length - 1].timestamp
    : null

  return { items, next_cursor }
}
