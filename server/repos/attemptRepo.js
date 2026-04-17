/**
 * @module attemptRepo
 * Repository for task_run_attempts table queries.
 * All direct SQL access for the `task_run_attempts` table is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM task_run_attempts WHERE id = ?').get(id)
}

export function findByTaskId(taskId, db = getDb()) {
  return db.prepare(
    `SELECT id, attempt, session_key, tokens_input, tokens_output, cost_usd, model_used,
            status, started_at, completed_at, transcript_summary, result_text
     FROM task_run_attempts WHERE task_id = ? ORDER BY attempt`
  ).all(taskId)
}

export function countByTaskId(taskId, db = getDb()) {
  return db.prepare('SELECT COUNT(*) as c FROM task_run_attempts WHERE task_id = ?').get(taskId)
}

export function findLastSessionKey(taskId, db = getDb()) {
  return db.prepare(
    'SELECT session_key FROM task_run_attempts WHERE task_id = ? ORDER BY attempt DESC LIMIT 1'
  ).get(taskId)
}

export function getCumulativeUsage(taskId, db = getDb()) {
  return db.prepare(
    `SELECT COALESCE(SUM(tokens_input), 0) as total_input,
            COALESCE(SUM(tokens_output), 0) as total_output,
            COALESCE(SUM(cost_usd), 0) as total_cost,
            COUNT(*) as attempt_count
     FROM task_run_attempts WHERE task_id = ?`
  ).get(taskId)
}

export function create(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO task_run_attempts (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateCompletion(id, updates, db = getDb()) {
  db.prepare(
    `UPDATE task_run_attempts SET tokens_input = ?, tokens_output = ?, cost_usd = ?,
     status = ?, completed_at = datetime('now') WHERE id = ?`
  ).run(updates.tokens_input, updates.tokens_output, updates.cost_usd, updates.status, id)
}

export function updateResultText(id, resultText, db = getDb()) {
  db.prepare('UPDATE task_run_attempts SET result_text = ? WHERE id = ?').run(resultText, id)
}

/**
 * Persist the §01 §4 decision record + the concrete engine used.
 * Phase E column adds — both nullable until dispatch writes them.
 */
export function updateDecisionRecord(id, decisionJson, engineUsed, db = getDb()) {
  db.prepare(
    'UPDATE task_run_attempts SET decision_json = ?, engine_used = ? WHERE id = ?'
  ).run(decisionJson, engineUsed, id)
}

export function deleteByTaskId(taskId, db = getDb()) {
  db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(taskId)
}

export function deleteByProjectId(projectId, db = getDb()) {
  db.prepare(
    'DELETE FROM task_run_attempts WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)'
  ).run(projectId)
}

export function getAttemptHistoryByProject(projectId, db = getDb()) {
  return db.prepare(
    `SELECT tra.task_id, tra.session_key, tra.attempt
     FROM task_run_attempts tra JOIN tasks t ON t.id = tra.task_id
     WHERE t.project_id = ? ORDER BY tra.rowid DESC`
  ).all(projectId)
}
