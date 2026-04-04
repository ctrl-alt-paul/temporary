/**
 * @module validationReportRepo
 * Repository for validation_reports table queries.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM validation_reports WHERE id = ?').get(id)
}

export function findByProposalId(proposalId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM validation_reports WHERE proposal_id = ? ORDER BY created_at DESC'
  ).all(proposalId)
}

export function findByIdeaId(ideaId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM validation_reports WHERE idea_id = ? ORDER BY created_at DESC'
  ).all(ideaId)
}

export function findByProjectId(projectId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM validation_reports WHERE project_id = ? ORDER BY created_at DESC LIMIT 1'
  ).get(projectId)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO validation_reports (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE validation_reports SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function updateStatus(id, status, db = getDb()) {
  db.prepare('UPDATE validation_reports SET status = ? WHERE id = ?').run(status, id)
}
