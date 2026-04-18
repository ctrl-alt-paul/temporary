/**
 * @module authorityRulesRepo
 * Repository for the authority_rules table — data-driven governance cascade
 * queried on every Dex/specialist/CEO action. Consumed by authorityService.
 * Spec: docs/dex/phase-e/01-authority-model.md §2
 */
import { getDb } from '../db/sqlite.js'

/**
 * @typedef {Object} AuthorityRule
 * @property {string} id
 * @property {'global'|'project'|'role'} scope
 * @property {string|null} project_id
 * @property {string|null} role
 * @property {string} action                     // action name, or '*' for wildcard
 * @property {string|null} condition_json
 * @property {'auto'|'escalate'|'block'|'log_only'} resolution
 * @property {string|null} rationale
 * @property {string} created_by                 // 'seed' | 'ceo' | 'dex'
 * @property {string} updated_at
 */

/** @returns {AuthorityRule[]} */
export function listAll(db = getDb()) {
  return db.prepare('SELECT * FROM authority_rules ORDER BY scope, project_id, role, action').all()
}

/** @returns {AuthorityRule|null} */
export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM authority_rules WHERE id = ?').get(id) || null
}

/**
 * Composite-key lookup for idempotent upsert. Returns the single row matching
 * (scope, project_id, role, action) exactly — NULL-safe via the `IS` operator.
 * Backed by `uniq_authority_rules_composite` (migration 085).
 *
 * @param {Object} q
 * @param {'global'|'project'|'role'} q.scope
 * @param {string|null} [q.project_id]
 * @param {string|null} [q.role]
 * @param {string} q.action
 * @returns {AuthorityRule|null}
 */
export function findByComposite({ scope, project_id = null, role = null, action }, db = getDb()) {
  return db.prepare(`
    SELECT * FROM authority_rules
    WHERE scope = ?
      AND project_id IS ?
      AND role IS ?
      AND action = ?
  `).get(scope, project_id, role, action) || null
}

/**
 * Cascade-ordered lookup for `resolve()`. Returns the single most-specific rule
 * matching the query, or null if no rule matches.
 *
 * Specificity (higher = wins):
 *   3 — project_id matches + role matches
 *   2 — project_id matches + rule role is NULL (project-wide)
 *   1 — project_id NULL on rule + role matches (role-global)
 *   0 — project_id NULL + role NULL (global default)
 *
 * Exact action beats wildcard ('*') at the same specificity level.
 *
 * @param {Object} q
 * @param {string} q.action                       action being resolved
 * @param {string|null} [q.projectId]             project context (null for system-level)
 * @param {string|null} [q.role]                  caller role ('dex', 'ceo', 'specialist', ...)
 * @returns {AuthorityRule|null}
 */
export function findMostSpecific({ action, projectId = null, role = null }, db = getDb()) {
  const sql = `
    SELECT *,
      CASE
        WHEN project_id IS :projectId AND role IS :role      THEN 3
        WHEN project_id IS :projectId AND role IS NULL       THEN 2
        WHEN project_id IS NULL       AND role IS :role      THEN 1
        WHEN project_id IS NULL       AND role IS NULL       THEN 0
        ELSE -1
      END AS specificity,
      CASE WHEN action = :action THEN 1 ELSE 0 END AS exact_action
    FROM authority_rules
    WHERE (action = :action OR action = '*')
      AND (project_id IS :projectId OR project_id IS NULL)
      AND (role IS :role OR role IS NULL)
    ORDER BY specificity DESC, exact_action DESC
    LIMIT 1
  `
  // Note: SQLite's `IS` operator compares NULL equal to NULL (unlike `=`) — required
  // for matching rules whose project_id/role columns are NULL against NULL-valued params.
  return db.prepare(sql).get({ action, projectId, role }) || null
}

/**
 * Insert a rule. `id`, `scope`, `action`, `resolution`, `created_by` required.
 * @returns {AuthorityRule}
 */
export function insert(rule, db = getDb()) {
  const { id, scope, project_id = null, role = null, action, condition_json = null, resolution, rationale = null, created_by } = rule
  db.prepare(`
    INSERT INTO authority_rules (id, scope, project_id, role, action, condition_json, resolution, rationale, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, scope, project_id, role, action, condition_json, resolution, rationale, created_by)
  return findById(id, db)
}

/**
 * Patch a rule. Only whitelisted fields applied; `id` and `created_by` are immutable.
 * @returns {AuthorityRule|null}
 */
export function updateById(id, patch, db = getDb()) {
  const allowed = ['scope', 'project_id', 'role', 'action', 'condition_json', 'resolution', 'rationale']
  const fields = []
  const values = []
  for (const [k, v] of Object.entries(patch)) {
    if (!allowed.includes(k)) continue
    fields.push(`${k} = ?`)
    values.push(v)
  }
  if (fields.length === 0) return findById(id, db)
  fields.push(`updated_at = datetime('now')`)
  values.push(id)
  db.prepare(`UPDATE authority_rules SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  return findById(id, db)
}

/** @returns {boolean} true if a row was deleted */
export function deleteById(id, db = getDb()) {
  const info = db.prepare('DELETE FROM authority_rules WHERE id = ?').run(id)
  return info.changes > 0
}
