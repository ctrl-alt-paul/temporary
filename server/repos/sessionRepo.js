/**
 * @module sessionRepo
 * Repository for project_chat_sessions and project_chat_messages table queries.
 * All direct SQL access for chat sessions is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

// ─── Sessions ──────────────────────────────────────────────────────────────

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM project_chat_sessions WHERE id = ?').get(id)
}

export function findByProjectId(projectId, sessionType = null, db = getDb()) {
  if (sessionType) {
    return db.prepare('SELECT * FROM project_chat_sessions WHERE project_id = ? AND session_type = ? ORDER BY created_at DESC').all(projectId, sessionType)
  }
  return db.prepare('SELECT * FROM project_chat_sessions WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
}

export function findActiveByProjectId(projectId, sessionType = 'chat', db = getDb()) {
  return db.prepare(
    "SELECT * FROM project_chat_sessions WHERE project_id = ? AND status = 'active' AND session_type = ? ORDER BY created_at DESC LIMIT 1"
  ).get(projectId, sessionType)
}

export function createSession(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO project_chat_sessions (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateSession(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE project_chat_sessions SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function deleteSession(id, db = getDb()) {
  db.prepare('DELETE FROM project_chat_messages WHERE session_id = ?').run(id)
  db.prepare('DELETE FROM project_chat_sessions WHERE id = ?').run(id)
}

// ─── Messages ──────────────────────────────────────────────────────────────

export function findMessageById(id, db = getDb()) {
  return db.prepare('SELECT * FROM project_chat_messages WHERE id = ?').get(id)
}

export function findMessagesBySession(projectId, sessionId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM project_chat_messages WHERE project_id = ? AND session_id = ? ORDER BY created_at ASC'
  ).all(projectId, sessionId)
}

export function findMessagesByProject(projectId, db = getDb()) {
  return db.prepare('SELECT * FROM project_chat_messages WHERE project_id = ? ORDER BY created_at ASC').all(projectId)
}

export function addMessage(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO project_chat_messages (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}
