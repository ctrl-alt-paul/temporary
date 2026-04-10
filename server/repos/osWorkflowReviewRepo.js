/**
 * @module osWorkflowReviewRepo
 * Repository for the os_workflow_reviews table.
 */
import { getDb } from '../db/sqlite.js'

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_workflow_reviews (${cols.join(', ')}) VALUES (${placeholders})`)
    .run(...cols.map((c) => fields[c]))
}

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM os_workflow_reviews WHERE id = ?').get(id)
}

export function findByWorkflowId(workflowId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_workflow_reviews WHERE workflow_id = ? ORDER BY created_at DESC',
  ).all(workflowId)
}

export function updateFields(id, updates, db = getDb()) {
  const entries = Object.entries(updates).filter(([, v]) => v !== undefined)
  if (entries.length === 0) return
  const sets = entries.map(([k]) => `${k} = ?`)
  const vals = entries.map(([, v]) => v)
  db.prepare(`UPDATE os_workflow_reviews SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}
