/**
 * @module auditRepo
 * Repository for audit_log table queries.
 * Consolidates the shared logAudit function that was duplicated in 5 services.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'

export function logAudit(eventType, entityType, entityId, projectId, message, metadata = {}, db = getDb()) {
  db.prepare(
    `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
  ).run(randomUUID(), eventType, entityType, entityId, projectId, message, JSON.stringify(metadata))
}

export function findPendingGateAdvance(projectId, db = getDb()) {
  return db.prepare(
    `SELECT id FROM audit_log WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED'
     AND metadata_json LIKE '%"pending":true%' LIMIT 1`
  ).get(projectId)
}

export function findLatestPendingGateAdvance(projectId, db = getDb()) {
  return db.prepare(
    `SELECT id, metadata_json FROM audit_log WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED'
     AND metadata_json LIKE '%"pending":true%' ORDER BY created_at DESC LIMIT 1`
  ).get(projectId)
}

export function updateMetadata(id, metadataJson, db = getDb()) {
  db.prepare('UPDATE audit_log SET metadata_json = ? WHERE id = ?').run(metadataJson, id)
}

export function findValidationCommitHash(taskId, db = getDb()) {
  return db.prepare(
    "SELECT metadata_json FROM audit_log WHERE event_type = 'TASK_VALIDATION_PASSED' AND entity_id = ? ORDER BY created_at DESC LIMIT 1"
  ).get(taskId)
}

export function deleteByProjectId(projectId, db = getDb()) {
  db.prepare('DELETE FROM audit_log WHERE project_id = ?').run(projectId)
}

export function countPendingGates(db = getDb()) {
  return db.prepare(
    "SELECT COUNT(*) as count FROM audit_log WHERE event_type = 'GATE_ADVANCE_REQUESTED' AND metadata_json LIKE '%\"pending\":true%'"
  ).get()
}
