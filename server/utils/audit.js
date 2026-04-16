// Shared audit-log helper used by gate, task, impact, reset, and orchestrator services.
// Phase C: post-insert hook projects mapped events to persistent notifications
// via notificationDispatcher.processFromAudit(). See docs/dex/09h-integration.md §2.
import { randomUUID } from 'crypto'

/**
 * Insert an entry into the audit_log table. After the INSERT, the notification
 * dispatcher is called to project the event into the persistent notifications
 * table if it matches a rule from spec 06 §5.
 * @param {import('better-sqlite3').Database} db
 * @param {string} eventType
 * @param {string} entityType
 * @param {string} entityId
 * @param {string} projectId
 * @param {string} message
 * @param {object|null} [metadata=null]
 * @param {string|null} [actor=null] — who triggered this: 'ceo', 'dex', 'sub-agent:knox', etc.
 */
export function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null, actor = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at, actor)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null, actor)

  // Phase C dispatcher hook — projects audit events to persistent notifications.
  // Non-fatal: notification failure must never break the source event.
  try {
    import('../services/notificationDispatcher.js').then(d => {
      d.processFromAudit({ eventType, entityType, entityId, projectId, message, metadata })
    }).catch(() => {})
  } catch { /* dispatcher not loaded yet during early startup */ }
}
