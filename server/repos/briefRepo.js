/**
 * @module briefRepo
 * Repository for brief table queries.
 * All direct SQL access for the `briefs` table is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM briefs WHERE id = ?').get(id)
}

export function findLatestByProjectId(projectId, db = getDb()) {
  return db.prepare('SELECT * FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1').get(projectId)
}

export function findLatestByIdeaId(ideaId, db = getDb()) {
  return db.prepare('SELECT * FROM briefs WHERE idea_id = ? ORDER BY version DESC LIMIT 1').get(ideaId)
}

export function findByProjectId(projectId, db = getDb()) {
  return db.prepare(
    'SELECT id, idea_id, project_id, version, status, content_json, created_at, approved_at, approved_by FROM briefs WHERE project_id = ? ORDER BY version DESC'
  ).all(projectId)
}

export function findContentById(id, db = getDb()) {
  return db.prepare('SELECT content_json FROM briefs WHERE id = ?').get(id)
}

export function maxVersionByProjectId(projectId, db = getDb()) {
  return db.prepare('SELECT COALESCE(MAX(version), 0) as max_version FROM briefs WHERE project_id = ?').get(projectId)
}

export function maxVersionByIdeaId(ideaId, db = getDb()) {
  return db.prepare('SELECT COALESCE(MAX(version), 0) as max_v FROM briefs WHERE idea_id = ?').get(ideaId)
}

export function findByIdeaIdAndVersion(ideaId, version, db = getDb()) {
  return db.prepare('SELECT id FROM briefs WHERE idea_id = ? AND version = ? LIMIT 1').get(ideaId, version)
}

export function countByIdeaId(ideaId, db = getDb()) {
  return db.prepare('SELECT COUNT(*) as count FROM briefs WHERE idea_id = ?').get(ideaId)
}

export function countDrafts(db = getDb()) {
  return db.prepare("SELECT COUNT(*) as count FROM briefs WHERE status = 'draft'").get()
}

export function listDraftsWithIdea(db = getDb()) {
  return db.prepare(
    `SELECT b.id, b.idea_id, b.version, b.status, b.created_at, b.content_json, i.name as idea_name
     FROM briefs b JOIN ideas i ON i.id = b.idea_id
     WHERE b.status = 'draft' ORDER BY b.created_at ASC`
  ).all()
}

export function listRecentWithIdea(limit, db = getDb()) {
  return db.prepare(
    `SELECT b.id, b.idea_id, b.status, b.created_at, b.approved_at, i.name as idea_name
     FROM briefs b JOIN ideas i ON i.id = b.idea_id
     ORDER BY b.created_at DESC LIMIT ?`
  ).all(limit)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO briefs (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateStatus(id, status, db = getDb()) {
  db.prepare('UPDATE briefs SET status = ? WHERE id = ?').run(status, id)
}

export function approve(id, db = getDb()) {
  db.prepare("UPDATE briefs SET status = 'approved', approved_at = datetime('now'), approved_by = 'CEO' WHERE id = ?").run(id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM briefs WHERE id = ?').run(id)
}
