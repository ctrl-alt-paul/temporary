/**
 * @module osContractRepo
 * Repository for `os_parser_contracts` table — normalised parser/marker contract metadata.
 * Phase 1 of the Validation/Playbooks/Prompts OS — additive only.
 * Operationally critical because parser contracts are the most fragile part of the OS.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM os_parser_contracts WHERE id = ?').get(id)
}

export function findActiveByKey(contractKey, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_parser_contracts WHERE contract_key = ? AND active = 1'
  ).get(contractKey)
}

export function findByDefinitionId(definitionId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM os_parser_contracts WHERE definition_id = ? ORDER BY contract_key'
  ).all(definitionId)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM os_parser_contracts WHERE 1=1'
  const params = []
  if (typeof filters.active === 'boolean') {
    sql += ' AND active = ?'
    params.push(filters.active ? 1 : 0)
  }
  sql += ' ORDER BY contract_key'
  return db.prepare(sql).all(...params)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO os_parser_contracts (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE os_parser_contracts SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function deactivate(id, db = getDb()) {
  db.prepare("UPDATE os_parser_contracts SET active = 0, updated_at = datetime('now') WHERE id = ?")
    .run(id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM os_parser_contracts WHERE id = ?').run(id)
}
