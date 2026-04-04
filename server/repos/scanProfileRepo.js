/**
 * @module scanProfileRepo
 * Repository for scan_profiles table queries.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM scan_profiles WHERE id = ?').get(id)
}

export function listAll(db = getDb()) {
  return db.prepare('SELECT * FROM scan_profiles ORDER BY created_at DESC').all()
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO scan_profiles (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE scan_profiles SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM scan_profiles WHERE id = ?').run(id)
}

export function findEnabled(db = getDb()) {
  return db.prepare('SELECT * FROM scan_profiles WHERE enabled = 1 ORDER BY created_at DESC').all()
}
