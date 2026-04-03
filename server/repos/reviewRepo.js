/**
 * @module reviewRepo
 * Repository for project_reviews table queries.
 */
import { getDb } from '../db/sqlite.js'

export function findLatestByProjectId(projectId, db = getDb()) {
  return db.prepare('SELECT * FROM project_reviews WHERE project_id = ? ORDER BY created_at DESC LIMIT 1').get(projectId)
}

export function deleteByProjectId(projectId, db = getDb()) {
  db.prepare('DELETE FROM project_reviews WHERE project_id = ?').run(projectId)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO project_reviews (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}
