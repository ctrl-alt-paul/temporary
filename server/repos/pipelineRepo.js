/**
 * @module pipelineRepo
 * Repository for pipeline_runs table queries.
 * All direct SQL access for the `pipeline_runs` table is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM pipeline_runs WHERE id = ?').get(id)
}

export function findRunningByProjectId(projectId, db = getDb()) {
  return db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
}

export function findActiveByProjectId(projectId, db = getDb()) {
  return db.prepare(
    "SELECT id, log_json FROM pipeline_runs WHERE project_id = ? AND status IN ('running', 'paused')"
  ).get(projectId)
}

export function findCurrentByProjectId(projectId, db = getDb()) {
  return db.prepare(
    'SELECT id, status, current_task_id FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1'
  ).get(projectId)
}

export function findLatestByProjectId(projectId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1'
  ).get(projectId)
}

export function findStartedAt(id, db = getDb()) {
  return db.prepare('SELECT started_at FROM pipeline_runs WHERE id = ?').get(id)
}

export function listByProjectId(projectId, db = getDb()) {
  return db.prepare(
    `SELECT id, project_id, status, current_stage, from_stage, tasks_completed, stages_completed,
            total_cost_usd, error, log_json, started_at, updated_at, completed_at
     FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC`
  ).all(projectId)
}

export function listRunning(db = getDb()) {
  return db.prepare("SELECT * FROM pipeline_runs WHERE status = 'running'").all()
}

export function updateCurrentStage(id, stage, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET current_stage = ?, updated_at = datetime('now') WHERE id = ?").run(stage, id)
}

export function updateCurrentTask(id, taskId, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET current_task_id = ?, updated_at = datetime('now') WHERE id = ?").run(taskId, id)
}

export function updateTasksCompleted(id, count, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET tasks_completed = ?, updated_at = datetime('now') WHERE id = ?").run(count, id)
}

export function updateLog(id, logJson, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET log_json = ?, updated_at = datetime('now') WHERE id = ?").run(logJson, id)
}

export function pause(id, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(id)
}

export function setError(id, error, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?").run(error, id)
}

export function cancel(id, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?").run(id)
}

export function complete(id, totalCost, db = getDb()) {
  db.prepare("UPDATE pipeline_runs SET status = 'completed', total_cost_usd = ?, updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?").run(totalCost, id)
}

export function deleteByProjectId(projectId, db = getDb()) {
  db.prepare('DELETE FROM pipeline_runs WHERE project_id = ?').run(projectId)
}
