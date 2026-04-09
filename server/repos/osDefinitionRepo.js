/**
 * @module osDefinitionRepo
 * Repository for `os_definitions` and `os_definition_versions` tables.
 * Phase 1 of the Validation/Playbooks/Prompts OS — additive only,
 * no current runtime path reads from these tables.
 */
import { getDb } from '../db/sqlite.js'

// ─── os_definitions ─────────────────────────────────────────────────────────

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM os_definitions WHERE id = ?').get(id)
}

export function findByKey(key, db = getDb()) {
  return db.prepare('SELECT * FROM os_definitions WHERE key = ?').get(key)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM os_definitions WHERE 1=1'
  const params = []
  if (filters.definition_type) { sql += ' AND definition_type = ?'; params.push(filters.definition_type) }
  if (filters.owner_domain)    { sql += ' AND owner_domain = ?';    params.push(filters.owner_domain) }
  if (filters.status)          { sql += ' AND status = ?';          params.push(filters.status) }
  if (filters.search) {
    sql += ' AND (key LIKE ? OR title LIKE ?)'
    const like = `%${filters.search}%`
    params.push(like, like)
  }
  sql += ' ORDER BY definition_type, key'
  return db.prepare(sql).all(...params)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_definitions (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE os_definitions SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function setCurrentVersion(id, versionId, db = getDb()) {
  db.prepare("UPDATE os_definitions SET current_version_id = ?, updated_at = datetime('now') WHERE id = ?")
    .run(versionId, id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM os_definitions WHERE id = ?').run(id)
}

export function countByType(db = getDb()) {
  return db.prepare(
    'SELECT definition_type, COUNT(*) as count FROM os_definitions GROUP BY definition_type'
  ).all()
}

// ─── os_definition_versions ─────────────────────────────────────────────────

export function findVersionById(versionId, db = getDb()) {
  return db.prepare('SELECT * FROM os_definition_versions WHERE id = ?').get(versionId)
}

export function findVersionsByDefinition(definitionId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_definition_versions WHERE definition_id = ? ORDER BY version_number DESC'
  ).all(definitionId)
}

export function findLatestVersion(definitionId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_definition_versions WHERE definition_id = ? ORDER BY version_number DESC LIMIT 1'
  ).get(definitionId)
}

export function createVersion(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_definition_versions (${cols.join(', ')}) VALUES (${placeholders})`)
    .run(...vals)
}

/** Append-only history: next version number = max + 1 */
export function nextVersionNumber(definitionId, db = getDb()) {
  const row = db.prepare(
    'SELECT COALESCE(MAX(version_number), 0) AS n FROM os_definition_versions WHERE definition_id = ?'
  ).get(definitionId)
  return (row?.n ?? 0) + 1
}

/** Find the active draft version (published_at IS NULL) for a definition, if any. */
export function findDraftVersion(definitionId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_definition_versions WHERE definition_id = ? AND published_at IS NULL ORDER BY version_number DESC LIMIT 1'
  ).get(definitionId)
}

/**
 * Update mutable fields of a version row. Callers must enforce the
 * draft-only invariant — this repo function is intentionally low-level.
 */
export function updateVersionFields(versionId, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE os_definition_versions SET ${sets.join(', ')} WHERE id = ?`).run(...vals, versionId)
}
