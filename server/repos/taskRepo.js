/**
 * @module taskRepo
 * Repository for task table queries.
 * All direct SQL access for the `tasks` table is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare(
    `SELECT t.*, d.name as department_name
     FROM tasks t LEFT JOIN departments d ON d.id = t.department_id
     WHERE t.id = ?`
  ).get(id)
}

export function findByIdWithProject(id, db = getDb()) {
  return db.prepare(
    `SELECT t.*, d.name as department_name, p.name as project_name,
            p.stage as project_stage, p.slug as project_slug, p.path as project_path,
            p.tech_stack as project_tech_stack, p.runtime_type as project_runtime_type,
            p.test_command as project_test_command, p.verify_command as project_verify_command
     FROM tasks t
     LEFT JOIN departments d ON d.id = t.department_id
     LEFT JOIN projects p ON p.id = t.project_id
     WHERE t.id = ?`
  ).get(id)
}

export function findByIdWithProjectPath(id, db = getDb()) {
  return db.prepare(
    `SELECT t.*, p.path as project_path
     FROM tasks t JOIN projects p ON p.id = t.project_id
     WHERE t.id = ?`
  ).get(id)
}

export function findByProjectId(projectId, options = {}, db = getDb()) {
  let sql = `SELECT t.*, d.name as department_name,
    (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key
    FROM tasks t LEFT JOIN departments d ON d.id = t.department_id WHERE t.project_id = ?`
  const params = [projectId]
  if (options.stage) { sql += ' AND t.stage = ?'; params.push(options.stage) }
  if (options.status) { sql += ' AND t.status = ?'; params.push(options.status) }
  sql += ' ORDER BY t.sort_order ASC, t.created_at ASC'
  return db.prepare(sql).all(...params)
}

export function findAll(filters = {}, db = getDb()) {
  let sql = `SELECT t.*, d.name as department_name, p.name as project_name
    FROM tasks t LEFT JOIN departments d ON d.id = t.department_id
    LEFT JOIN projects p ON p.id = t.project_id WHERE 1=1`
  const params = []
  if (filters.projectId) { sql += ' AND t.project_id = ?'; params.push(filters.projectId) }
  if (filters.status) { sql += ' AND t.status = ?'; params.push(filters.status) }
  if (filters.stage) { sql += ' AND t.stage = ?'; params.push(filters.stage) }
  sql += ' ORDER BY t.updated_at DESC'
  return db.prepare(sql).all(...params)
}

export function findActiveByProject(projectId, db = getDb()) {
  return db.prepare(
    `SELECT t.*, d.name as department_name
     FROM tasks t LEFT JOIN departments d ON d.id = t.department_id
     WHERE t.project_id = ? AND t.status IN ('in_progress', 'validating', 'manual_in_progress')
     LIMIT 1`
  ).get(projectId)
}

export function findNextRunnable(projectId, stage, db = getDb()) {
  return db.prepare(
    `SELECT t.*, d.name as department_name
     FROM tasks t LEFT JOIN departments d ON d.id = t.department_id
     WHERE t.project_id = ? AND t.stage = ? AND t.status = 'queued'
     ORDER BY COALESCE(t.sort_order, 999) ASC LIMIT 1`
  ).get(projectId, stage)
}

export function findStageTasks(projectId, stage, db = getDb()) {
  return db.prepare(
    `SELECT id, title, department_id, stage, task_type
     FROM tasks WHERE project_id = ? AND stage = ? AND status IN ('queued', 'manual_in_progress')
     ORDER BY sort_order ASC, created_at ASC`
  ).all(projectId, stage)
}

export function findStageTasksAll(projectId, stage, db = getDb()) {
  return db.prepare('SELECT * FROM tasks WHERE project_id = ? AND stage = ?').all(projectId, stage)
}

export function countDoneByStage(projectId, stage, db = getDb()) {
  return db.prepare(
    "SELECT COUNT(*) as c FROM tasks WHERE project_id = ? AND stage = ? AND status = 'done'"
  ).get(projectId, stage)
}

export function countByStatus(projectId, status, db = getDb()) {
  return db.prepare('SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status = ?').get(projectId, status)
}

export function countRunningExcept(projectId, excludeId, db = getDb()) {
  return db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status IN ('in_progress', 'validating') AND id != ?"
  ).get(projectId, excludeId)
}

export function listIdsAndStatus(projectId, db = getDb()) {
  return db.prepare('SELECT id, title, status FROM tasks WHERE project_id = ?').all(projectId)
}

export function listForAssessment(projectId, db = getDb()) {
  return db.prepare('SELECT id, title, status, stage FROM tasks WHERE project_id = ?').all(projectId)
}

export function countByProject(projectId, db = getDb()) {
  return db.prepare('SELECT COUNT(*) as count FROM tasks WHERE project_id = ?').get(projectId)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateStatus(id, status, db = getDb()) {
  db.prepare("UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id)
}

export function updateFields(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  if (!keys.includes('updated_at')) sets.push("updated_at = datetime('now')")
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function markDone(id, db = getDb()) {
  db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now'), status_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(id)
}

export function resetToQueued(id, db = getDb()) {
  db.prepare("UPDATE tasks SET status = 'queued', completed_at = NULL, status_reason = NULL, validation_attempts = 0, updated_at = datetime('now') WHERE id = ?").run(id)
}

export function sendBack(id, db = getDb()) {
  db.prepare(
    "UPDATE tasks SET status = 'queued', engine_override = CASE WHEN engine_override = 'manual' THEN NULL ELSE engine_override END, completed_at = NULL, validation_attempts = 0, updated_at = datetime('now') WHERE id = ?"
  ).run(id)
}

export function incrementValidationAttempts(id, db = getDb()) {
  db.prepare("UPDATE tasks SET validation_attempts = COALESCE(validation_attempts, 0) + 1, updated_at = datetime('now') WHERE id = ?").run(id)
}

export function deleteById(id, db = getDb()) {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
}

export function deleteByProjectId(projectId, db = getDb()) {
  db.prepare('DELETE FROM tasks WHERE project_id = ?').run(projectId)
}
