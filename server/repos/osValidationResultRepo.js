/**
 * @module osValidationResultRepo
 * Repository for `os_validation_results` — structured per-attempt validation
 * output. Multiple results per attempt are supported because different
 * validation definitions may review the same run.
 *
 * Phase 3 of the Validation/Playbooks/Prompts OS — additive only.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM os_validation_results WHERE id = ?').get(id)
}

export function findByAttemptId(attemptId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_validation_results WHERE attempt_id = ? ORDER BY created_at ASC'
  ).all(attemptId)
}

export function findByDefinitionId(definitionId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_validation_results WHERE validation_definition_id = ? ORDER BY created_at DESC'
  ).all(definitionId)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM os_validation_results WHERE 1=1'
  const params = []
  if (filters.attempt_id)               { sql += ' AND attempt_id = ?';               params.push(filters.attempt_id) }
  if (filters.validation_definition_id) { sql += ' AND validation_definition_id = ?'; params.push(filters.validation_definition_id) }
  if (filters.status)                   { sql += ' AND status = ?';                   params.push(filters.status) }
  if (filters.classification)           { sql += ' AND classification = ?';           params.push(filters.classification) }
  sql += ' ORDER BY created_at DESC'
  return db.prepare(sql).all(...params)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_validation_results (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM os_validation_results WHERE id = ?').run(id)
}

export function deleteByAttemptId(attemptId, db = getDb()) {
  db.prepare('DELETE FROM os_validation_results WHERE attempt_id = ?').run(attemptId)
}

/** Group result counts by status for a definition. */
export function countByStatusForDefinition(definitionId, db = getDb()) {
  return db.prepare(
    `SELECT status, COUNT(*) AS count
     FROM os_validation_results
     WHERE validation_definition_id = ?
     GROUP BY status`
  ).all(definitionId)
}

/** Group result counts by classification for a definition (NULL excluded). */
export function countByClassificationForDefinition(definitionId, db = getDb()) {
  return db.prepare(
    `SELECT classification, COUNT(*) AS count
     FROM os_validation_results
     WHERE validation_definition_id = ? AND classification IS NOT NULL
     GROUP BY classification`
  ).all(definitionId)
}
