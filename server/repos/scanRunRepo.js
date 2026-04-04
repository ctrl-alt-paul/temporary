/**
 * @module scanRunRepo
 * Repository for scan_runs table queries.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM scan_runs WHERE id = ?').get(id)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM scan_runs'
  const conditions = []
  const params = []

  if (filters.mode) {
    conditions.push('mode = ?')
    params.push(filters.mode)
  }
  if (filters.status) {
    conditions.push('status = ?')
    params.push(filters.status)
  }

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ')
  }
  sql += ' ORDER BY created_at DESC'

  return db.prepare(sql).all(...params)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO scan_runs (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE scan_runs SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function updateStatus(id, status, db = getDb()) {
  db.prepare('UPDATE scan_runs SET status = ? WHERE id = ?').run(status, id)
}

export function findRunning(db = getDb()) {
  return db.prepare("SELECT * FROM scan_runs WHERE status = 'running'").all()
}

export function incrementProposalCount(id, db = getDb()) {
  db.prepare('UPDATE scan_runs SET proposals_created = proposals_created + 1 WHERE id = ?').run(id)
}
