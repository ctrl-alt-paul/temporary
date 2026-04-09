/**
 * @module osBindingRepo
 * Repository for `os_bindings` table — declares where a managed definition applies.
 * Phase 1 of the Validation/Playbooks/Prompts OS — additive only.
 * Full precedence resolution arrives in Phase 2 Task 02.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM os_bindings WHERE id = ?').get(id)
}

export function findByDefinitionId(definitionId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_bindings WHERE definition_id = ? ORDER BY priority DESC, created_at ASC'
  ).all(definitionId)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM os_bindings WHERE 1=1'
  const params = []
  if (filters.binding_type)  { sql += ' AND binding_type = ?';  params.push(filters.binding_type) }
  if (filters.department_id) { sql += ' AND department_id = ?'; params.push(filters.department_id) }
  if (filters.stage)         { sql += ' AND stage = ?';         params.push(filters.stage) }
  if (filters.task_type)     { sql += ' AND task_type = ?';     params.push(filters.task_type) }
  if (filters.runtime_type)  { sql += ' AND runtime_type = ?';  params.push(filters.runtime_type) }
  if (filters.engine_type)   { sql += ' AND engine_type = ?';   params.push(filters.engine_type) }
  if (filters.project_id)    { sql += ' AND project_id = ?';    params.push(filters.project_id) }
  if (typeof filters.active === 'boolean') {
    sql += ' AND active = ?'
    params.push(filters.active ? 1 : 0)
  }
  sql += ' ORDER BY priority DESC, created_at ASC'
  return db.prepare(sql).all(...params)
}

export function countByDefinitionId(definitionId, db = getDb()) {
  const row = db.prepare(
    'SELECT COUNT(*) as count FROM os_bindings WHERE definition_id = ?'
  ).get(definitionId)
  return row?.count ?? 0
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_bindings (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE os_bindings SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM os_bindings WHERE id = ?').run(id)
}

export function deleteByDefinitionId(definitionId, db = getDb()) {
  db.prepare('DELETE FROM os_bindings WHERE definition_id = ?').run(definitionId)
}
