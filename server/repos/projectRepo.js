/**
 * @module projectRepo
 * Repository for project table queries.
 * All direct SQL access for the `projects` table is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
}

export function findPathById(id, db = getDb()) {
  const row = db.prepare('SELECT path FROM projects WHERE id = ?').get(id)
  return row?.path || null
}

export function findBuildEngine(id, db = getDb()) {
  const row = db.prepare('SELECT build_engine FROM projects WHERE id = ?').get(id)
  return row?.build_engine || null
}

export function findDefaultModel(id, db = getDb()) {
  const row = db.prepare('SELECT default_model FROM projects WHERE id = ?').get(id)
  return row?.default_model || null
}

export function findChatModel(id, db = getDb()) {
  const row = db.prepare('SELECT chat_model, default_model FROM projects WHERE id = ?').get(id)
  return row || null
}

export function findSlug(slug, db = getDb()) {
  return db.prepare('SELECT slug FROM projects WHERE slug = ?').get(slug)
}

export function listAll(filters = {}, db = getDb()) {
  let sql = 'SELECT * FROM projects WHERE 1=1'
  const params = []
  if (filters.status) { sql += ' AND status = ?'; params.push(filters.status) }
  if (filters.stage) { sql += ' AND stage = ?'; params.push(filters.stage) }
  sql += ' ORDER BY updated_at DESC'
  return db.prepare(sql).all(...params)
}

export function listForDevOps(db = getDb()) {
  return db.prepare(
    `SELECT id, name, slug, description, path, runtime_type, service_name, port, ports,
            github_repo, tech_stack, runtime_config, stage, status, published_url,
            created_at, updated_at
     FROM projects WHERE status != 'archived' ORDER BY updated_at DESC`
  ).all()
}

export function findForDevOps(id, db = getDb()) {
  return db.prepare(
    `SELECT id, name, slug, description, path, runtime_type, service_name, port, ports,
            github_repo, tech_stack, runtime_config, stage, status, published_url,
            created_at, updated_at
     FROM projects WHERE id = ?`
  ).get(id)
}

export function create(fields, db = getDb()) {
  const { id, name, slug, description, tech_stack, stage, status, created_at, updated_at, ...rest } = fields
  const cols = ['id', 'name', 'slug', 'description', 'tech_stack', 'stage', 'status', 'created_at', 'updated_at']
  const vals = [id, name, slug, description, tech_stack, stage, status, created_at, updated_at]
  for (const [k, v] of Object.entries(rest)) {
    cols.push(k)
    vals.push(v)
  }
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO projects (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateField(id, field, value, db = getDb()) {
  db.prepare(`UPDATE projects SET ${field} = ?, updated_at = datetime('now') WHERE id = ?`).run(value, id)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function updateStage(id, stage, db = getDb()) {
  db.prepare("UPDATE projects SET stage = ?, status = 'active', updated_at = datetime('now') WHERE id = ?").run(stage, id)
}

// Conditional-write variant: only updates when the row's current stage matches
// `expectedFromStage`. Returns true when a row was updated, false when the
// WHERE clause matched nothing (someone raced us). Used by gateService to
// make forward gate advances idempotent under concurrent callers.
export function updateStageIfMatches(id, expectedFromStage, toStage, db = getDb()) {
  const result = db.prepare(
    "UPDATE projects SET stage = ?, status = 'active', updated_at = datetime('now') WHERE id = ? AND stage = ?"
  ).run(toStage, id, expectedFromStage)
  return result.changes > 0
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM projects WHERE id = ?').run(id)
}

export function countActive(db = getDb()) {
  return db.prepare("SELECT COUNT(*) as count FROM projects WHERE status != 'archived'").get()
}

export function countByStatus(status, db = getDb()) {
  return db.prepare('SELECT COUNT(*) as count FROM projects WHERE status = ?').get(status)
}

export function totalSpend(db = getDb()) {
  return db.prepare('SELECT COALESCE(SUM(token_spent), 0) as total FROM projects').get()
}

export function totalBudget(db = getDb()) {
  return db.prepare('SELECT COALESCE(SUM(token_budget), 0) as total FROM projects WHERE token_budget IS NOT NULL').get()
}
