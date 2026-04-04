/**
 * @module proposalRepo
 * Repository for proposals table queries.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM proposals WHERE id = ?').get(id)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM proposals'
  const conditions = []
  const params = []

  if (filters.status) {
    conditions.push('status = ?')
    params.push(filters.status)
  }
  if (filters.type) {
    conditions.push('type = ?')
    params.push(filters.type)
  }
  if (filters.target_project_id) {
    conditions.push('target_project_id = ?')
    params.push(filters.target_project_id)
  }

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ')
  }
  sql += ' ORDER BY created_at DESC'

  return db.prepare(sql).all(...params)
}

export function countByStatus(db = getDb()) {
  const rows = db.prepare(
    `SELECT status, COUNT(*) as count FROM proposals GROUP BY status`
  ).all()
  const result = { pending: 0, approved: 0, rejected: 0, shelved: 0, merged: 0, total: 0 }
  for (const row of rows) {
    result[row.status] = row.count
    result.total += row.count
  }
  return result
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO proposals (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE proposals SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function updateStatus(id, status, reviewedAt = null, db = getDb()) {
  if (reviewedAt) {
    db.prepare('UPDATE proposals SET status = ?, reviewed_at = ? WHERE id = ?').run(status, reviewedAt, id)
  } else {
    db.prepare('UPDATE proposals SET status = ? WHERE id = ?').run(status, id)
  }
}

export function findSimilar(title, excludeId = null, db = getDb()) {
  if (excludeId) {
    return db.prepare(
      'SELECT * FROM proposals WHERE title LIKE ? AND id != ? ORDER BY created_at DESC'
    ).all(`%${title}%`, excludeId)
  }
  return db.prepare(
    'SELECT * FROM proposals WHERE title LIKE ? ORDER BY created_at DESC'
  ).all(`%${title}%`)
}

export function findByTargetProject(projectId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM proposals WHERE target_project_id = ? ORDER BY created_at DESC'
  ).all(projectId)
}

export function listPending(db = getDb()) {
  return db.prepare(
    "SELECT * FROM proposals WHERE status = 'pending' ORDER BY created_at DESC"
  ).all()
}
