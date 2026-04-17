/**
 * @module dex/approvalsService
 * Phase B approvals stub. Approvals are audit_log rows with:
 *   event_type = 'dex_approval_queued'
 *   tool_name  = <target tool>
 *   output_json.status = 'pending' | 'approved' | 'rejected' | 'expired'
 * Pinned so they survive retention pruning while pending.
 *
 * When spec 06 notifications lands, the same rows also spawn a notification
 * row per event; UI surface unchanged.
 *
 * Spec: docs/dex/08i-approvals-stub.md
 */
import { getDb } from '../../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import * as ledger from './ledger.js'

const DEFAULT_EXPIRY_HOURS = 24
const EXPIRY_BY_REASON = {
  send_back_stage: 24 * 7,
  danger_zone: 24,
  budget_stop: 8,
  budget_throttle: 4,
  subagent_escalation: 24,
}

/**
 * Enqueue an approval. Writes a ledger row flagged for approval. The caller
 * (toolbelt wrapper) returns the id so the CEO-facing UI can link to it.
 */
export function enqueue({
  actor, target_tool, target_input, project_id, session_id, parent_action_id,
  reason, severity,
}) {
  const expiresAt = new Date(Date.now() + (EXPIRY_BY_REASON[reason] || DEFAULT_EXPIRY_HOURS) * 60 * 60 * 1000).toISOString()
  const id = randomUUID()

  const db = getDb()
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at,
                           actor, tool_name, input_json, output_json,
                           parent_action_id, session_id, severity, pinned)
      VALUES (?, 'dex_approval_queued', 'approval', ?, ?, ?, ?, datetime('now'),
              ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    id, id, project_id || null,
    `approval queued: ${actor} wants to ${target_tool}`,
    JSON.stringify({ reason, expires_at: expiresAt }),
    actor || 'dex', target_tool,
    JSON.stringify(target_input || {}),
    JSON.stringify({ status: 'pending', reason, expires_at: expiresAt, queued_at: new Date().toISOString() }),
    parent_action_id || null, session_id || null, severity || 'warn',
  )
  return id
}

export function findPending(id) {
  const row = getDb().prepare(
    `SELECT * FROM audit_log WHERE id = ? AND event_type = 'dex_approval_queued'`
  ).get(id)
  if (!row) return null
  let out = {}
  try { out = JSON.parse(row.output_json || '{}') } catch { out = {} }
  if (out.status && out.status !== 'pending') return null
  if (out.expires_at && new Date(out.expires_at).getTime() < Date.now()) return null
  return hydrate(row)
}

export function findAny(id) {
  const row = getDb().prepare(
    `SELECT * FROM audit_log WHERE id = ? AND event_type = 'dex_approval_queued'`
  ).get(id)
  return row ? hydrate(row) : null
}

/** List. Default includes only pending + non-expired; pass { status: 'any' } for all. */
export function list({ status = 'pending', project_id = null, limit = 100 } = {}) {
  const rows = getDb().prepare(`
    SELECT * FROM audit_log
      WHERE event_type = 'dex_approval_queued'
      ${project_id ? 'AND project_id = ?' : ''}
      ORDER BY created_at DESC LIMIT ?
  `).all(...(project_id ? [project_id, limit] : [limit]))
  const out = rows.map(hydrate)
  if (status === 'any') return out
  return out.filter(r => {
    if (status === 'pending') return r.output?.status === 'pending' && !isExpired(r.output?.expires_at)
    return r.output?.status === status
  })
}

/**
 * Mark an approval resolved. Records the outcome in the ledger.
 * @param {string} id
 * @param {'approved'|'rejected'|'expired'} status
 * @param {Object} [meta]  { resolution_action_id, resolved_by }
 */
export function markResolved(id, status, meta = {}) {
  const row = findAny(id)
  if (!row) return null
  const now = new Date().toISOString()
  const newOutput = { ...(row.output || {}), status, resolved_at: now, ...meta }
  getDb().prepare(`UPDATE audit_log SET output_json = ? WHERE id = ?`).run(JSON.stringify(newOutput), id)
  return findAny(id)
}

/**
 * Approve: resolve + invoke the target tool with _bypass_gates.
 * Returns the toolbelt result; the approval row links to the result via
 * resolution_action_id.
 */
export async function approve(id, { actor = 'ceo' } = {}) {
  const approval = findPending(id)
  if (!approval) return { ok: false, error: 'not_found_or_resolved_or_expired', reason: 'not_pending' }

  const { invoke } = await import('./toolbelt.js')
  const result = await invoke(approval.tool_name, approval.input, {
    actor,
    parentActionId: approval.id,
    projectId: approval.project_id,
    mode: 'manual',
    _bypass_gates: true,
  })

  // CEO's intent is approval regardless of dispatch outcome. On failure, the
  // status is 'approved_but_failed' so history distinguishes "CEO rejected"
  // from "CEO approved, execution failed." 'rejected' is reserved for
  // explicit reject() calls.
  markResolved(id, result.ok ? 'approved' : 'approved_but_failed', {
    resolution_action_id: result.actionId || null,
    resolved_by: actor,
    result_error: result.ok ? null : result.error,
  })

  // Best-effort: after resolving, kick the revert queue in case this unblocks anything
  try {
    const { processQueue } = await import('./revert.js')
    processQueue().catch(() => {})
  } catch { /* ignore */ }

  return result
}

export function reject(id, { actor = 'ceo' } = {}) {
  const approval = findPending(id)
  if (!approval) return { ok: false, error: 'not_found_or_resolved_or_expired', reason: 'not_pending' }
  markResolved(id, 'rejected', { resolved_by: actor })
  ledger.writeStart({
    actor,
    tool_name: 'reject_approval',
    entity_type: 'approval', entity_id: id,
    project_id: approval.project_id,
    input: { approval_id: id, target_tool: approval.tool_name },
    parent_action_id: id,
    severity: 'info',
  })
  return { ok: true, resolved: 'rejected' }
}

export function defer(id, { hours = 1 } = {}) {
  const approval = findPending(id)
  if (!approval) return null
  const newExpiry = new Date(Date.now() + Number(hours) * 60 * 60 * 1000).toISOString()
  const newOutput = { ...(approval.output || {}), expires_at: newExpiry, deferred_until: newExpiry }
  getDb().prepare(`UPDATE audit_log SET output_json = ? WHERE id = ?`).run(JSON.stringify(newOutput), id)
  return findAny(id)
}

/** Background pass: mark expired anything past expires_at. Idempotent. */
export function expireStale() {
  const now = new Date().toISOString()
  const rows = getDb().prepare(
    `SELECT id, output_json FROM audit_log WHERE event_type = 'dex_approval_queued'`
  ).all()
  let count = 0
  for (const row of rows) {
    try {
      const out = JSON.parse(row.output_json || '{}')
      if (out.status === 'pending' && out.expires_at && out.expires_at < now) {
        markResolved(row.id, 'expired')
        count++
      }
    } catch { /* skip */ }
  }
  return count
}

// ─── Internals ─────────────────────────────────────────────────────────────

function hydrate(row) {
  const h = {
    ...row,
    input: safeParse(row.input_json),
    output: safeParse(row.output_json),
    metadata: safeParse(row.metadata_json),
  }
  // Enrich with resolved names for CEO display
  h.enriched = enrichApproval(h)
  return h
}

/**
 * Resolve entity IDs to human-readable names for the approval card.
 * Returns { title, description, project_name, entity_name, entity_link }.
 */
function enrichApproval(approval) {
  const db = getDb()
  const input = approval.input || {}
  const toolName = approval.tool_name || ''
  const result = { title: '', description: '', project_name: null, entity_name: null, entity_link: null }

  // Resolve project name
  if (approval.project_id) {
    const proj = db.prepare('SELECT name FROM projects WHERE id = ?').get(approval.project_id)
    result.project_name = proj?.name || approval.project_id
  }

  // Resolve entity names based on tool + input
  try {
    if (toolName === 'delete_task' || toolName === 'reset_task') {
      const task = db.prepare('SELECT title, id FROM tasks WHERE id = ?').get(input.id)
      result.entity_name = task?.title || input.id
      result.entity_link = task ? `/projects/${approval.project_id}?tab=build&task=${task.id}` : null
      const verb = toolName === 'delete_task' ? 'Delete' : 'Reset'
      result.title = `${verb} task "${result.entity_name}"`
      result.description = `Dex wants to ${verb.toLowerCase()} this task${result.project_name ? ` in ${result.project_name}` : ''}`
    } else if (toolName === 'convert_proposal_to_project') {
      const prop = db.prepare('SELECT title, id FROM proposals WHERE id = ?').get(input.proposal_id)
      result.entity_name = prop?.title || input.proposal_id
      result.entity_link = prop ? `/proposals/${prop.id}` : null
      result.title = `Convert proposal "${result.entity_name}" to project`
      result.description = `Dex wants to create a new project from this proposal`
    } else if (toolName === 'publish_definition_version') {
      const def = db.prepare('SELECT title, id FROM os_definitions WHERE id = ?').get(input.definition_id || input.id)
      result.entity_name = def?.title || input.definition_id || input.id
      result.title = `Publish definition "${result.entity_name}"`
      result.description = 'Dex wants to publish a new version of this OS definition'
    } else if (toolName === 'revert_definition') {
      const def = db.prepare('SELECT title, id FROM os_definitions WHERE id = ?').get(input.definition_id || input.id)
      result.entity_name = def?.title || input.definition_id || input.id
      result.title = `Revert definition "${result.entity_name}"`
      result.description = 'Dex wants to revert this OS definition to a previous version'
    } else if (toolName === 'approve_proposal') {
      const prop = db.prepare('SELECT title, id FROM proposals WHERE id = ?').get(input.proposal_id || input.id)
      result.entity_name = prop?.title || input.proposal_id || input.id
      result.entity_link = prop ? `/proposals/${prop.id}` : null
      result.title = `Approve proposal "${result.entity_name}"`
      result.description = 'Dex wants to approve this proposal without CEO review'
    } else if (toolName === 'create_project_from_brief') {
      result.title = 'Create new project from brief'
      result.description = `Dex wants to create a new project${result.project_name ? ` (from ${result.project_name})` : ''}`
    } else if (toolName === 'advance_gate' || toolName === 'approve_gate') {
      result.title = `Advance pipeline gate${result.project_name ? ` for ${result.project_name}` : ''}`
      result.description = 'Dex believes this stage is ready to advance'
    } else if (toolName === 'send_back_stage') {
      result.title = `Send back stage${result.project_name ? ` for ${result.project_name}` : ''}`
      result.description = 'Dex wants to send a project back to a previous stage'
    } else {
      // Generic fallback
      const readable = toolName.replace(/_/g, ' ')
      result.title = `${readable.charAt(0).toUpperCase()}${readable.slice(1)}`
      result.description = `Dex wants to perform: ${readable}${result.project_name ? ` on ${result.project_name}` : ''}`
    }
  } catch {
    // DB lookup failed — use generic
    const readable = toolName.replace(/_/g, ' ')
    result.title = readable.charAt(0).toUpperCase() + readable.slice(1)
    result.description = approval.message || `Dex wants to ${readable}`
  }

  return result
}

function safeParse(s) { if (s == null) return null; try { return JSON.parse(s) } catch { return null } }
function isExpired(iso) { return iso && new Date(iso).getTime() < Date.now() }
