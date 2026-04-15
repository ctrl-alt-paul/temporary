/**
 * @module dex/toolbelt
 * The Dex tool chokepoint. Every Dex-initiated mutation passes through
 * invoke(). Synchronously writes a ledger row, runs gates (danger-zone,
 * budget, concurrency for sub-agents), dispatches the underlying service
 * call, captures output + compensating action, returns a structured result.
 *
 * Never throws — all failure modes return { ok: false, ... }.
 *
 * Spec: docs/dex/04-tools-and-ledger.md, docs/dex/08c-ledger-wrapper.md
 */
import { findTool } from './toolRegistry/index.js'
import * as ledger from './ledger.js'
import * as dangerZoneGate from './gates/dangerZoneGate.js'
import * as budgetGate from './gates/budgetGate.js'
import * as settingsService from './settingsService.js'

/**
 * @typedef {Object} InvokeCtx
 * @property {'ceo'|'dex'|string} actor
 * @property {string} [parentActionId]
 * @property {string} [sessionId]
 * @property {string} [projectId]
 * @property {'manual'|'supervised'|'autonomous'|'continuous'} [mode]
 * @property {boolean} [_bypass_gates]        set only by approval-resolution path
 */

/**
 * @typedef {Object} InvokeResult
 * @property {boolean} ok
 * @property {string} [actionId]
 * @property {any} [output]
 * @property {string} [error]
 * @property {'validation'|'unknown_tool'|'concurrency'|'danger_zone'|'budget'|'dispatch'|'shadow'|'stopped'} [reason]
 * @property {string[]} [errors]
 * @property {string} [queued_approval_id]
 */

/**
 * @param {string} toolName
 * @param {object} input
 * @param {InvokeCtx} ctx
 * @returns {Promise<InvokeResult>}
 */
export async function invoke(toolName, input, ctx = {}) {
  try {
    return await _invoke(toolName, input, ctx)
  } catch (err) {
    // Hard safety net: invoke() MUST never throw (08c §2). Any unexpected
    // throw — typically a DB-layer error during ledger write — surfaces as a
    // structured error so callers (chat handler, approval resolver, tests)
    // get a uniform shape back.
    console.error('[Toolbelt] invoke unexpected error:', err)
    return { ok: false, reason: 'dispatch', error: `toolbelt_internal_error: ${err.message || String(err)}` }
  }
}

async function _invoke(toolName, input, ctx) {
  const tool = findTool(toolName)
  if (!tool) return { ok: false, reason: 'unknown_tool', error: `tool "${toolName}" not in registry` }

  // 0. Global STOP check — dex_state set to stopped_graceful or _hard blocks new work
  const dexState = settingsService.get('dex_state', null)
  if (dexState && !ctx._bypass_gates) {
    return { ok: false, reason: 'stopped', error: `Dex is ${dexState} — resume first` }
  }

  // 1. Input validation
  const validation = tool.validateInput(input)
  if (!validation.ok) return { ok: false, reason: 'validation', errors: validation.errors, error: validation.errors.join('; ') }

  const actor = ctx.actor || 'dex'
  const mode = ctx.mode || 'manual'

  // 2. Danger-zone gate (unless bypassed by approval resolver)
  if (tool.danger_zone && !ctx._bypass_gates) {
    const dz = dangerZoneGate.check(toolName, { mode, projectId: ctx.projectId })
    if (!dz.allowed) {
      const actionId = writeGateDenyRow(tool, input, ctx, 'danger_zone', dz.reason)
      // Never-allowlistable tools and supervised-mode blocks both enqueue an
      // approval so the CEO can resolve it from the Dex HQ Approvals tab.
      const approvalId = await enqueueApprovalIfAppropriate({
        tool, input, ctx, reason: dz.reason === 'never_allowlistable' ? 'danger_zone' : 'danger_zone',
        severity: tool.severity === 'danger' ? 'danger' : 'warn', parentActionId: actionId,
      })
      return { ok: false, actionId, reason: 'danger_zone', error: dz.reason, queued_approval_id: approvalId }
    }
  }

  // 3. Budget gate
  if (!ctx._bypass_gates) {
    const verdict = await budgetGate.check(toolName, ctx)
    if (verdict.action === 'stop' || verdict.action === 'approve-first') {
      const actionId = writeGateDenyRow(tool, input, ctx, 'budget', verdict.reason || verdict.action)
      const approvalId = await enqueueApprovalIfAppropriate({
        tool, input, ctx,
        reason: verdict.severity === 'stop' ? 'budget_stop' : 'budget_throttle',
        severity: verdict.severity === 'stop' ? 'critical' : 'warn',
        parentActionId: actionId,
      })
      return { ok: false, actionId, reason: 'budget', error: verdict.reason || verdict.action, queued_approval_id: approvalId }
    }
    // 'throttle' and 'allow' both proceed; 'throttle' signals tier downgrade (handled by sub-agent invocation module)
    if (verdict.action === 'throttle') ctx._throttle = true
  }

  // 4. Capture before
  let beforeSnapshot = null
  try { beforeSnapshot = tool.captureBefore(input) } catch (err) {
    return { ok: false, reason: 'dispatch', error: `captureBefore threw: ${err.message}` }
  }

  // 5. Ledger write (parent row, synchronous)
  const actionId = ledger.writeStart({
    actor,
    tool_name: toolName,
    entity_type: inferEntityType(tool),
    entity_id: inferEntityId(input, beforeSnapshot),
    project_id: ctx.projectId || input?.project_id || beforeSnapshot?.project_id || null,
    input,
    before_snapshot: beforeSnapshot,
    parent_action_id: ctx.parentActionId || null,
    session_id: ctx.sessionId || null,
    severity: tool.severity || 'info',
    metadata: { mode, throttled: ctx._throttle || false },
  })

  // 6. Shadow mode — ledger only, skip dispatch
  if (settingsService.get('toolbelt_shadow', false)) {
    ledger.updateAfter(actionId, {
      output: { shadow: true, skipped: 'dispatch' },
      after_snapshot: null,
      compensating_action: { type: 'none', reason: 'shadow_mode' },
    })
    return { ok: true, actionId, output: { shadow: true }, reason: 'shadow' }
  }

  // 7. Dispatch
  let output
  try {
    output = await tool.dispatch(input, ctx)
  } catch (err) {
    ledger.writeDispatchFailure(actionId, err)
    return { ok: false, actionId, reason: 'dispatch', error: err.message || String(err) }
  }

  // 8. Capture after + compensating action
  let afterSnapshot = null
  try { afterSnapshot = tool.captureAfter(output, input) } catch { /* non-fatal */ }
  let compensating
  try { compensating = tool.compensating_action(input, output, beforeSnapshot) }
  catch { compensating = { type: 'none', reason: 'compensating_action_threw' } }

  // Patch entity_id if the tool created a new entity whose id only becomes
  // known post-dispatch (create_task, create_proposal, etc).
  const resolvedEntityId = inferEntityId(input, beforeSnapshot) ?? output?.id ?? afterSnapshot?.id ?? null
  if (resolvedEntityId) ledger.updateEntityId(actionId, resolvedEntityId)

  ledger.updateAfter(actionId, {
    output,
    after_snapshot: afterSnapshot,
    compensating_action: compensating,
  })

  // Link legacy audit rows that the dispatched service wrote during the same
  // entity mutation (taskService.createTask → logAudit('TASK_CREATED', ...))
  // under this ledger row as children. Purely for ledger cleanliness; safe
  // because legacy rows always have tool_name IS NULL.
  if (resolvedEntityId) ledger.linkLegacyChildren(actionId, resolvedEntityId)

  return { ok: true, actionId, output }
}

/** Common helper for writing a ledger row when a gate denies — keeps it reversible to "deny" in history. */
function writeGateDenyRow(tool, input, ctx, deniedBy, reason) {
  const actionId = ledger.writeStart({
    actor: ctx.actor || 'dex',
    tool_name: tool.name,
    entity_type: inferEntityType(tool),
    entity_id: inferEntityId(input, null),
    project_id: ctx.projectId || input?.project_id || null,
    input,
    parent_action_id: ctx.parentActionId || null,
    session_id: ctx.sessionId || null,
    severity: tool.severity || 'info',
    metadata: { mode: ctx.mode || 'manual' },
  })
  ledger.writeDeny(actionId, { denied_by: deniedBy, reason })
  return actionId
}

/** Best-effort entity_type inference from capability group. Only used for filtering; rough is fine. */
function inferEntityType(tool) {
  const map = {
    task: 'task', scheduling: 'job', project: 'project', deliverable: 'deliverable',
    proposal: 'proposal', os: 'os_definition', brief: 'brief', ideas: 'idea',
    scan: 'scan_profile', chat: 'session', memory: 'note', credits: 'credits',
    notifications: 'notification', subagent: 'sub_agent_spawn',
  }
  return map[tool.capability_group] || null
}

function inferEntityId(input, before) {
  return input?.id ?? before?.id ?? null
}

async function enqueueApprovalIfAppropriate({ tool, input, ctx, reason, severity, parentActionId }) {
  // Only enqueue when the actor is Dex or a sub-agent; CEO actions in manual
  // mode that somehow hit a gate are anomalies worth surfacing but not
  // queuing (CEO should see the error directly).
  const actor = ctx.actor || 'dex'
  if (actor === 'ceo' && ctx.mode === 'manual') return null
  try {
    const { enqueue } = await import('./approvalsService.js')
    return enqueue({
      actor,
      target_tool: tool.name,
      target_input: input,
      project_id: ctx.projectId || null,
      session_id: ctx.sessionId || null,
      parent_action_id: parentActionId,
      reason,
      severity,
    })
  } catch (err) {
    console.error('[Toolbelt] approval enqueue failed:', err.message)
    return null
  }
}
