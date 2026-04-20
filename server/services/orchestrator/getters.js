/**
 * Deliverable read-only getters — shared by deliverables.js (create flow)
 * and deliverableReview.js (review flow). Extracted to a separate module
 * so both writers can import without circular dependencies.
 *
 * Extracted from orchestratorService.js as part of M2 refactor (2026-04-20).
 * @module server/services/orchestrator/getters
 */
import { getDb } from '../../db/sqlite.js'

export function getDeliverable(id) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.id = ? AND td.archived_at IS NULL
  `).get(id)
}

export function getTaskDeliverable(taskId) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.task_id = ? AND td.archived_at IS NULL
    ORDER BY td.created_at DESC LIMIT 1
  `).get(taskId)
}

export function getProjectDeliverables(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, t.stage as task_stage, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.project_id = ? AND td.archived_at IS NULL
    ORDER BY td.created_at DESC
  `).all(projectId)
}
