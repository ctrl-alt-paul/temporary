/**
 * Department service — CRUD, config updates, and activity queries.
 */
import { getDb } from '../db/sqlite.js'

// ─── Read ───────────────────────────────────────────────────────────────

export function listDepartments() {
  const db = getDb()
  return db.prepare('SELECT * FROM departments ORDER BY sort_order').all().map(hydrate)
}

export function getDepartment(id) {
  const db = getDb()
  const dept = db.prepare('SELECT * FROM departments WHERE id = ?').get(id)
  return dept ? hydrate(dept) : null
}

// ─── Update ─────────────────────────────────────────────────────────────

export function updateDepartment(id, updates) {
  const db = getDb()
  const allowed = ['name', 'role', 'model_primary', 'model_secondary', 'token_budget', 'is_active']
  const sets = []
  const params = []

  for (const [key, value] of Object.entries(updates)) {
    if (allowed.includes(key)) {
      let val = value
      // Validate model format: empty/null clears, otherwise must be provider/model
      if (key === 'model_primary' || key === 'model_secondary') {
        if (!val || String(val).trim() === '') {
          val = null
        } else {
          val = String(val).trim()
          if (!val.includes('/')) continue
        }
      }
      sets.push(`${key} = ?`)
      params.push(key === 'is_active' ? (val ? 1 : 0) : val)
    }
  }

  if (sets.length === 0) return getDepartment(id)

  sets.push("updated_at = datetime('now')")
  params.push(id)

  db.prepare(`UPDATE departments SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  return getDepartment(id)
}

// ─── Playbook ───────────────────────────────────────────────────────────

export function getPlaybook(id) {
  const db = getDb()
  const dept = db.prepare('SELECT playbook_json FROM departments WHERE id = ?').get(id)
  if (!dept || !dept.playbook_json) return null
  try { return JSON.parse(dept.playbook_json) } catch { return null }
}

export function updatePlaybook(id, playbook) {
  const db = getDb()
  db.prepare(
    "UPDATE departments SET playbook_json = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(JSON.stringify(playbook), id)
  return getPlaybook(id)
}

// ─── Stats ──────────────────────────────────────────────────────────────

export function getDepartmentStats(id) {
  const db = getDb()

  const taskCounts = db.prepare(`
    SELECT
      COUNT(*) as total,
      COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0) as completed,
      COALESCE(SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END), 0) as in_progress,
      COALESCE(SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END), 0) as queued,
      COALESCE(SUM(token_actual), 0) as tokens_used
    FROM tasks WHERE department_id = ?
  `).get(id)

  const activeProjects = db.prepare(`
    SELECT DISTINCT p.id, p.name, p.stage, p.status
    FROM projects p
    JOIN tasks t ON t.project_id = p.id
    WHERE t.department_id = ? AND p.status = 'active'
  `).all(id)

  return {
    tasks: taskCounts || { total: 0, completed: 0, in_progress: 0, queued: 0, tokens_used: 0 },
    activeProjects,
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────

function hydrate(row) {
  return {
    ...row,
    is_active: !!row.is_active,
    playbook: row.playbook_json ? tryParse(row.playbook_json) : null,
  }
}

function tryParse(json) {
  try { return JSON.parse(json) } catch { return null }
}
