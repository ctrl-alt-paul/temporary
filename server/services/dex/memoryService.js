/**
 * @module dex/memoryService
 * Append-only markdown notes Dex keeps about projects and globally. Used for
 * cross-session memory — Dex writes observations, decisions, and context so
 * future sessions can pick up where previous ones left off.
 *
 * Spec: docs/dex/04-tools-and-ledger.md §2.10, docs/dex/08f-must-build-endpoints.md §7
 */
import { getDb } from '../../db/sqlite.js'
import { randomUUID } from 'node:crypto'

// ─── Project notes ──────────────────────────────────────────────────────────

export function appendProjectNote({ project_id, body }) {
  if (!project_id) throw new Error('project_id required')
  if (!body || typeof body !== 'string') throw new Error('body required (string)')
  const id = randomUUID()
  getDb().prepare(
    `INSERT INTO dex_project_notes (id, project_id, body) VALUES (?, ?, ?)`
  ).run(id, project_id, body)
  return findProjectNote(id)
}

export function findProjectNote(id) {
  return getDb().prepare('SELECT * FROM dex_project_notes WHERE id = ?').get(id) || null
}

export function listProjectNotes({ project_id, pinned = null, since = null, limit = 50 } = {}) {
  if (!project_id) throw new Error('project_id required')
  const where = ['project_id = ?']
  const values = [project_id]
  if (pinned !== null) { where.push('pinned = ?'); values.push(pinned ? 1 : 0) }
  if (since) { where.push('created_at >= ?'); values.push(since) }
  return getDb().prepare(
    `SELECT * FROM dex_project_notes WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`
  ).all(...values, Math.min(Number(limit) || 50, 500))
}

export function deleteProjectNote(id) {
  const note = findProjectNote(id)
  if (!note) return null
  getDb().prepare('DELETE FROM dex_project_notes WHERE id = ?').run(id)
  return note
}

export function setProjectNotePinned(id, pinned) {
  getDb().prepare('UPDATE dex_project_notes SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id)
  return findProjectNote(id)
}

// ─── Global notes ───────────────────────────────────────────────────────────

export function appendGlobalNote({ body }) {
  if (!body || typeof body !== 'string') throw new Error('body required (string)')
  const id = randomUUID()
  getDb().prepare(`INSERT INTO dex_global_notes (id, body) VALUES (?, ?)`).run(id, body)
  return findGlobalNote(id)
}

export function findGlobalNote(id) {
  return getDb().prepare('SELECT * FROM dex_global_notes WHERE id = ?').get(id) || null
}

export function listGlobalNotes({ pinned = null, since = null, limit = 50 } = {}) {
  const where = ['1=1']
  const values = []
  if (pinned !== null) { where.push('pinned = ?'); values.push(pinned ? 1 : 0) }
  if (since) { where.push('created_at >= ?'); values.push(since) }
  return getDb().prepare(
    `SELECT * FROM dex_global_notes WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`
  ).all(...values, Math.min(Number(limit) || 50, 500))
}

export function deleteGlobalNote(id) {
  const note = findGlobalNote(id)
  if (!note) return null
  getDb().prepare('DELETE FROM dex_global_notes WHERE id = ?').run(id)
  return note
}

export function setGlobalNotePinned(id, pinned) {
  getDb().prepare('UPDATE dex_global_notes SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id)
  return findGlobalNote(id)
}
