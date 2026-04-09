/**
 * @module osArtifactRepo
 * Repository for `os_artifacts` — typed evidence rows linked to an
 * os_attempt. Large content lives on the filesystem (storage_type='file');
 * this table holds metadata, excerpts, and pointers.
 *
 * Phase 3 of the Validation/Playbooks/Prompts OS — additive only.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM os_artifacts WHERE id = ?').get(id)
}

export function findByAttemptId(attemptId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_artifacts WHERE attempt_id = ? ORDER BY created_at ASC'
  ).all(attemptId)
}

export function findByAttemptAndType(attemptId, artifactType, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_artifacts WHERE attempt_id = ? AND artifact_type = ? ORDER BY created_at ASC'
  ).all(attemptId, artifactType)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM os_artifacts WHERE 1=1'
  const params = []
  if (filters.attempt_id)    { sql += ' AND attempt_id = ?';    params.push(filters.attempt_id) }
  if (filters.artifact_type) { sql += ' AND artifact_type = ?'; params.push(filters.artifact_type) }
  if (filters.storage_type)  { sql += ' AND storage_type = ?';  params.push(filters.storage_type) }
  sql += ' ORDER BY created_at ASC'
  return db.prepare(sql).all(...params)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_artifacts (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM os_artifacts WHERE id = ?').run(id)
}

export function deleteByAttemptId(attemptId, db = getDb()) {
  db.prepare('DELETE FROM os_artifacts WHERE attempt_id = ?').run(attemptId)
}
