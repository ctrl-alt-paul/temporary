/**
 * @module ideaRepo
 * Repository for ideas and idea_messages table queries.
 * All direct SQL access for the ideas tables is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

// ─── Ideas ─────────────────────────────────────────────────────────────────

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM ideas WHERE id = ?').get(id)
}

export function listAll(db = getDb()) {
  return db.prepare(
    `SELECT i.*,
       (SELECT COUNT(*) FROM canvas_items ci WHERE ci.idea_id = i.id) as canvas_count,
       (SELECT COUNT(DISTINCT ci.section) FROM canvas_items ci WHERE ci.idea_id = i.id) as sections_filled
     FROM ideas i WHERE i.archived_at IS NULL ORDER BY i.updated_at DESC`
  ).all()
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO ideas (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE ideas SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function updateName(id, name, db = getDb()) {
  db.prepare("UPDATE ideas SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name, id)
}

export function touch(id, db = getDb()) {
  db.prepare("UPDATE ideas SET updated_at = datetime('now') WHERE id = ?").run(id)
}

export function markBriefed(id, db = getDb()) {
  db.prepare("UPDATE ideas SET status = 'briefed', updated_at = datetime('now') WHERE id = ?").run(id)
}

export function resetToExploring(id, db = getDb()) {
  db.prepare("UPDATE ideas SET status = 'exploring', updated_at = datetime('now') WHERE id = ?").run(id)
}

export function linkToProject(id, projectId, db = getDb()) {
  db.prepare("UPDATE ideas SET project_id = ?, status = 'approved' WHERE id = ?").run(projectId, id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM ideas WHERE id = ?').run(id)
}

export function findExistingNames(name, likePattern, db = getDb()) {
  return db.prepare(
    'SELECT name FROM ideas WHERE archived_at IS NULL AND (name = ? OR name LIKE ?)'
  ).all(name, likePattern)
}

export function findByProjectId(projectId, db = getDb()) {
  return db.prepare('SELECT id FROM ideas WHERE project_id = ?').get(projectId)
}

export function countExploring(db = getDb()) {
  return db.prepare("SELECT COUNT(*) as count FROM ideas WHERE status = 'exploring'").get()
}

// ─── Messages ──────────────────────────────────────────────────────────────

export function getMessages(ideaId, db = getDb()) {
  return db.prepare('SELECT * FROM idea_messages WHERE idea_id = ? ORDER BY created_at ASC').all(ideaId)
}

export function findMessageById(id, db = getDb()) {
  return db.prepare('SELECT * FROM idea_messages WHERE id = ?').get(id)
}

export function addMessage(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO idea_messages (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function listRecentWithIdea(limit, db = getDb()) {
  return db.prepare(
    `SELECT im.id, im.idea_id, im.role, im.content, im.created_at, i.name as idea_name
     FROM idea_messages im JOIN ideas i ON i.id = im.idea_id
     ORDER BY im.created_at DESC LIMIT ?`
  ).all(limit)
}
