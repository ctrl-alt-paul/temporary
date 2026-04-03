/**
 * @module deliverableRepo
 * Repository for task_deliverables table queries.
 * All direct SQL access for the `task_deliverables` table is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

export function findByTaskId(taskId, db = getDb()) {
  return db.prepare('SELECT * FROM task_deliverables WHERE task_id = ?').all(taskId)
}

export function findByProjectId(projectId, db = getDb()) {
  return db.prepare('SELECT * FROM task_deliverables WHERE project_id = ?').all(projectId)
}

export function archiveByTaskId(taskId, archivedAt, db = getDb()) {
  db.prepare('UPDATE task_deliverables SET archived_at = ? WHERE task_id = ? AND archived_at IS NULL').run(archivedAt, taskId)
}

export function deleteByProjectId(projectId, db = getDb()) {
  db.prepare('DELETE FROM task_deliverables WHERE project_id = ?').run(projectId)
}
