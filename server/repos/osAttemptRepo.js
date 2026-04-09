/**
 * @module osAttemptRepo
 * Repository for `os_attempts` — canonical run/attempt records across
 * task runs, validation runs, scans, project chats, manual work, gates,
 * and scheduled jobs.
 *
 * Phase 3 of the Validation/Playbooks/Prompts OS — additive only,
 * no current runtime path writes here yet.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM os_attempts WHERE id = ?').get(id)
}

export function findBySource(sourceType, sourceId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_attempts WHERE source_type = ? AND source_id = ? ORDER BY started_at DESC'
  ).all(sourceType, sourceId)
}

export function findByProjectId(projectId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_attempts WHERE project_id = ? ORDER BY started_at DESC'
  ).all(projectId)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM os_attempts WHERE 1=1'
  const params = []
  if (filters.source_type)   { sql += ' AND source_type = ?';  params.push(filters.source_type) }
  if (filters.source_id)     { sql += ' AND source_id = ?';    params.push(filters.source_id) }
  if (filters.project_id)    { sql += ' AND project_id = ?';   params.push(filters.project_id) }
  if (filters.engine_type)   { sql += ' AND engine_type = ?';  params.push(filters.engine_type) }
  if (filters.status)        { sql += ' AND status = ?';       params.push(filters.status) }
  if (filters.department_id) { sql += ' AND department_id = ?'; params.push(filters.department_id) }
  sql += ' ORDER BY started_at DESC'
  return db.prepare(sql).all(...params)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_attempts (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE os_attempts SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM os_attempts WHERE id = ?').run(id)
}
