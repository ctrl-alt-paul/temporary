/**
 * @module dex/ledger
 * The Dex action ledger — write/update/find/mark-reverted operations against
 * the extended audit_log table (migration 058). Every mutation Dex performs
 * goes through here synchronously.
 *
 * Spec: docs/dex/04-tools-and-ledger.md §3, docs/dex/08c-ledger-wrapper.md §4
 */
import { getDb } from '../../db/sqlite.js'
import { randomUUID } from 'node:crypto'

const INSERT_SQL = `
  INSERT INTO audit_log (
    id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at,
    actor, tool_name, input_json, output_json, before_snapshot,
    compensating_action, parent_action_id, session_id, severity
  ) VALUES (
    ?, ?, ?, ?, ?, ?, ?, datetime('now'),
    ?, ?, ?, ?, ?, ?, ?, ?, ?
  )
`

/**
 * Write a new ledger row. Returns the new row's id. Synchronous — the row is
 * on disk before this function returns. Only writes rows that relate to a
 * tool invocation; for row updates (after dispatch) use `updateAfter()`.
 *
 * @param {Object} args
 * @param {string} args.actor                 'ceo' | 'dex' | `sub-agent:${key}` | 'system'
 * @param {string} args.tool_name
 * @param {string} [args.entity_type]
 * @param {string} [args.entity_id]
 * @param {string} [args.project_id]
 * @param {object} [args.input]               tool input — stringified
 * @param {any}    [args.before_snapshot]     opaque snapshot — stringified
 * @param {string} [args.parent_action_id]
 * @param {string} [args.session_id]
 * @param {'info'|'warn'|'danger'} [args.severity='info']
 * @param {string} [args.message]             human-readable summary
 * @param {object} [args.metadata]            extra metadata (mode, ctx bits)
 * @returns {string} the new row id
 */
export function writeStart(args) {
  const id = randomUUID()
  const {
    actor, tool_name, entity_type = null, entity_id = null, project_id = null,
    input, before_snapshot, parent_action_id = null, session_id = null,
    severity = 'info', message, metadata,
  } = args

  const derivedMessage = message || `${actor} → ${tool_name}(${entity_id ?? ''})`.trim()

  getDb().prepare(INSERT_SQL).run(
    id, 'dex_tool_invocation', entity_type, entity_id, project_id,
    derivedMessage, metadata ? JSON.stringify(metadata) : null,
    actor, tool_name,
    input !== undefined ? JSON.stringify(input) : null,
    null,                                                 // output_json — set by updateAfter
    before_snapshot !== undefined ? JSON.stringify(before_snapshot) : null,
    null,                                                 // compensating_action — set by updateAfter
    parent_action_id, session_id, severity,
  )
  return id
}

/**
 * Close out a ledger row after dispatch completes. Captures output, after-
 * snapshot, and the compensating-action recipe.
 *
 * @param {string} id
 * @param {Object} patch
 * @param {any}    [patch.output]
 * @param {any}    [patch.after_snapshot]
 * @param {object} [patch.compensating_action] recipe per spec 04 §3.2
 */
export function updateAfter(id, patch) {
  const fields = []
  const values = []
  if ('output' in patch) {
    fields.push('output_json = ?')
    values.push(patch.output !== undefined ? JSON.stringify(patch.output) : null)
  }
  if ('after_snapshot' in patch) {
    fields.push('after_snapshot = ?')
    values.push(patch.after_snapshot !== undefined ? JSON.stringify(patch.after_snapshot) : null)
  }
  if ('compensating_action' in patch) {
    fields.push('compensating_action = ?')
    values.push(patch.compensating_action !== undefined ? JSON.stringify(patch.compensating_action) : null)
  }
  if (fields.length === 0) return
  values.push(id)
  getDb().prepare(`UPDATE audit_log SET ${fields.join(', ')} WHERE id = ?`).run(...values)
}

/**
 * Patch entity_id on a ledger row. Used by the toolbelt after dispatch when
 * the created entity's id only becomes known post-dispatch (e.g. create_task).
 */
export function updateEntityId(id, entityId) {
  if (!entityId) return
  getDb().prepare('UPDATE audit_log SET entity_id = ? WHERE id = ? AND entity_id IS NULL').run(entityId, id)
}

/**
 * Link any legacy audit_log rows (tool_name IS NULL) written by a service
 * during dispatch to the ledger row that caused them. Identifies targets by
 * entity_id + created_at strictly after the ledger row — safe in practice
 * because dispatch completes synchronously within ms of the ledger write.
 *
 * Spec: docs/dex/08j-cleanup.md task #20; 08c §3 notes the two-row design.
 */
export function linkLegacyChildren(ledgerRowId, entityId) {
  if (!ledgerRowId || !entityId) return 0
  const row = getDb().prepare('SELECT created_at FROM audit_log WHERE id = ?').get(ledgerRowId)
  if (!row) return 0
  const res = getDb().prepare(
    `UPDATE audit_log
        SET parent_action_id = ?
      WHERE entity_id = ?
        AND tool_name IS NULL
        AND parent_action_id IS NULL
        AND id != ?
        AND created_at >= ?`
  ).run(ledgerRowId, entityId, ledgerRowId, row.created_at)
  return res.changes
}

/**
 * Record that an action failed during dispatch (non-zero exit from the service
 * call). Writes `output` with the error and sets compensating_action to
 * {type:'none', reason:'dispatch_failed'}.
 */
export function writeDispatchFailure(id, error) {
  updateAfter(id, {
    output: { error: String(error?.message || error) },
    compensating_action: { type: 'none', reason: 'dispatch_failed' },
  })
}

/**
 * Record that a gate rejected the invocation. No dispatch happened; no
 * compensating action needed.
 */
export function writeDeny(id, { denied_by, reason, approvalId = null }) {
  updateAfter(id, {
    output: { denied_by, reason, queued_approval_id: approvalId },
    compensating_action: { type: 'none', reason: `denied_by_${denied_by}` },
  })
}

/** Fetch one row by id. Parses JSON columns. */
export function findById(id) {
  const row = getDb().prepare('SELECT * FROM audit_log WHERE id = ?').get(id)
  return row ? hydrate(row) : null
}

/**
 * Return the transitive-closure of in-flight descendant ids — actions whose
 * parent chain traces back to `id` and whose output_json is still null.
 * Used by 08e revert-queue logic.
 * @returns {string[]}
 */
export function findInFlightDescendants(id) {
  // Only Dex-toolbelt-invoked rows (tool_name NOT NULL) have completion
  // semantics via output_json. Legacy audit rows linked here (via
  // linkLegacyChildren) always have output_json NULL and tool_name NULL —
  // they're informational, not in-flight. Filter them out or reverts get
  // stuck forever.
  const rows = getDb().prepare(`
    WITH RECURSIVE descendants(did) AS (
      SELECT id FROM audit_log WHERE parent_action_id = ?
      UNION ALL
      SELECT a.id FROM audit_log a
        JOIN descendants d ON a.parent_action_id = d.did
    )
    SELECT a.id FROM audit_log a
      JOIN descendants d ON a.id = d.did
     WHERE a.output_json IS NULL
       AND a.tool_name IS NOT NULL
  `).all(id)
  return rows.map(r => r.id)
}

/**
 * Mark an action as reverted by another action row. Bidirectional: also
 * stamps reverted_at on the original.
 */
export function markReverted(originalId, revertRowId) {
  getDb().prepare(`
    UPDATE audit_log SET reverted_by_action_id = ?, reverted_at = datetime('now')
    WHERE id = ?
  `).run(revertRowId, originalId)
}

/** List ledger rows with filters. Used by GET /api/dex/ledger. */
export function list(filter = {}) {
  const where = []
  const values = []
  if (filter.actor) { where.push('actor = ?'); values.push(filter.actor) }
  if (filter.tool_name) { where.push('tool_name = ?'); values.push(filter.tool_name) }
  if (filter.project_id) { where.push('project_id = ?'); values.push(filter.project_id) }
  if (filter.severity) { where.push('severity = ?'); values.push(filter.severity) }
  if (filter.pinned) { where.push('pinned = 1') }
  if (filter.since) { where.push("created_at >= ?"); values.push(filter.since) }
  if (filter.parent_action_id) { where.push('parent_action_id = ?'); values.push(filter.parent_action_id) }
  if (filter.event_type) { where.push('event_type = ?'); values.push(filter.event_type) }
  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const limit = Math.min(Number(filter.limit) || 100, 500)
  const rows = getDb().prepare(
    `SELECT * FROM audit_log ${whereClause} ORDER BY created_at DESC LIMIT ?`
  ).all(...values, limit)
  return rows.map(hydrate)
}

function hydrate(row) {
  return {
    ...row,
    metadata: safeParse(row.metadata_json),
    input: safeParse(row.input_json),
    output: safeParse(row.output_json),
    before_snapshot: safeParse(row.before_snapshot),
    after_snapshot: safeParse(row.after_snapshot),
    compensating_action: safeParse(row.compensating_action),
  }
}

function safeParse(s) {
  if (s == null) return null
  try { return JSON.parse(s) } catch { return null }
}
