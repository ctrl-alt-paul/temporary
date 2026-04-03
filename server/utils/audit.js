// Shared audit-log helper used by gate, task, impact, reset, and orchestrator services.
import { randomUUID } from 'crypto'

/**
 * Insert an entry into the audit_log table.
 * @param {import('better-sqlite3').Database} db
 * @param {string} eventType
 * @param {string} entityType
 * @param {string} entityId
 * @param {string} projectId
 * @param {string} message
 * @param {object|null} [metadata=null]
 */
export function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null)
}
