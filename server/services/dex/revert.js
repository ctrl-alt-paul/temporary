/**
 * @module dex/revert
 * Revert a ledgered action. Core pipeline + compensating-action dispatcher
 * + descendant queue (in-memory) for deferred reverts that are blocked by
 * in-flight descendants.
 *
 * Spec: docs/dex/08e-revert-mechanisms.md
 */
import * as ledger from './ledger.js'
import * as invokeToolBackend from './revertBackends/invokeTool.js'
import * as gitRevertBackend from './revertBackends/gitRevert.js'
import * as osFileWriteBackend from './revertBackends/osFileWrite.js'
import * as compositeBackend from './revertBackends/composite.js'

/** Map of recipe.type → backend module */
const BACKENDS = {
  invoke_tool: invokeToolBackend,
  git_revert: gitRevertBackend,
  os_file_write: osFileWriteBackend,
  composite: compositeBackend,
}

// ─── Deferred revert queue (in-memory) ─────────────────────────────────────
// Keyed by action_id being reverted. Fires when all descendants close.
// Not durable across restart — CEO re-requests after restart sees it stuck.

/** @type {Map<string, { ctx: object, requestedAt: string }>} */
const queuedReverts = new Map()

// ─── Entry points ──────────────────────────────────────────────────────────

/**
 * Revert an action by id. Returns a structured result; never throws.
 *
 * @param {string} actionId
 * @param {Object} ctx
 * @param {string} [ctx.actor='ceo']
 * @param {string} [ctx.sessionId]
 * @param {string} [ctx.projectId]
 * @returns {Promise<{ ok: boolean, actionId?: string, error?: string, reason?: string, blocked_on?: string[], queued?: boolean, cascade?: Array<{ id: string, ok: boolean, error?: string }> }>}
 */
export async function revert(actionId, ctx = {}) {
  const original = ledger.findById(actionId)
  if (!original) return { ok: false, error: 'action_not_found', reason: 'not_found' }

  // Guard: already reverted
  if (original.reverted_at) {
    return { ok: false, reason: 'already_reverted', error: 'action already reverted', blocked_on: [original.reverted_by_action_id] }
  }

  // Guard: irreversible recipe
  const recipe = original.compensating_action
  if (!recipe || recipe.type === 'none') {
    return {
      ok: false,
      reason: 'irreversible',
      error: recipe?.reason || 'no_compensating_action',
    }
  }

  // Guard: in-flight descendants — queue
  const inflight = ledger.findInFlightDescendants(actionId)
  if (inflight.length > 0) {
    queueRevert(actionId, ctx)
    return { ok: false, reason: 'queued', queued: true, blocked_on: inflight }
  }

  // Dispatch the recipe. Cascade parent reverts over children first.
  const cascadeResults = await cascadeChildrenFirst(actionId, ctx)
  const allChildrenOk = cascadeResults.every(r => r.ok)
  if (!allChildrenOk) {
    // Don't mark parent reverted when cascade partially failed; surface results
    return { ok: false, reason: 'cascade_partial_failure', cascade: cascadeResults }
  }

  const revertParentRow = ledger.writeStart({
    actor: ctx.actor || 'ceo',
    tool_name: 'revert_action',
    entity_type: 'audit_log',
    entity_id: actionId,
    project_id: ctx.projectId || original.project_id,
    input: { target_action_id: actionId },
    parent_action_id: ctx.parentActionId || null,
    session_id: ctx.sessionId || null,
    severity: original.severity === 'danger' ? 'danger' : 'warn',
    metadata: { recipe_type: recipe.type },
  })

  const result = await dispatch(recipe, { ...ctx, revertParentId: revertParentRow })

  if (!result.ok) {
    ledger.writeDispatchFailure(revertParentRow, new Error(result.error || 'revert_failed'))
    return { ok: false, reason: 'dispatch', error: result.error, actionId: revertParentRow }
  }

  // Success: link original ↔ revert, close the revert parent row with its own
  // compensating action (so the revert is itself reversible — revert-of-revert).
  ledger.markReverted(actionId, revertParentRow)
  ledger.updateAfter(revertParentRow, {
    output: result.output || { reverted: true },
    after_snapshot: null,
    compensating_action: buildReverseOfRevert(original),
  })

  return { ok: true, actionId: revertParentRow, cascade: cascadeResults }
}

/**
 * Public dispatch helper — invokes a compensating-action recipe directly.
 * Used by the composite backend to walk nested steps without re-entering
 * revert() (which expects an audit_log row).
 */
export async function dispatch(recipe, ctx) {
  if (!recipe || !recipe.type) return { ok: false, error: 'missing_recipe_type' }
  if (recipe.type === 'none') return { ok: false, error: recipe.reason || 'none_type_unrevertable' }
  const backend = BACKENDS[recipe.type]
  if (!backend) return { ok: false, error: `unknown_recipe_type:${recipe.type}` }
  try {
    return await backend.apply(recipe, ctx)
  } catch (err) {
    return { ok: false, error: err.message || String(err) }
  }
}

/**
 * Dry-run — compute what a revert would do without executing.
 * @param {string} actionId
 */
export function previewImpact(actionId) {
  const original = ledger.findById(actionId)
  if (!original) return { error: 'not_found' }

  const recipe = original.compensating_action
  const reversible = !!recipe && recipe.type !== 'none'
  const descendants = ledger.list({ parent_action_id: actionId, limit: 500 })
  const inflight = ledger.findInFlightDescendants(actionId)

  const warnings = []
  if (!reversible) warnings.push(`This action is irreversible (${recipe?.reason || 'no compensating action'}).`)
  if (inflight.length) warnings.push(`${inflight.length} descendant(s) in-flight; revert will queue.`)
  if (descendants.length) warnings.push(`Cascade will undo ${descendants.length} child action(s) first.`)

  return {
    action: {
      id: original.id,
      tool_name: original.tool_name,
      actor: original.actor,
      created_at: original.created_at,
      severity: original.severity,
    },
    reversible,
    compensating_action: recipe,
    descendants: descendants.map(d => ({
      id: d.id, tool_name: d.tool_name, in_flight: d.output === null,
    })),
    cascade_count: descendants.length,
    inflight_count: inflight.length,
    blocked: inflight.length > 0,
    warnings,
  }
}

/** Fire any queued reverts whose descendants have all completed. Called after each ledger update. */
export async function processQueue() {
  const fired = []
  for (const [actionId, entry] of queuedReverts) {
    const inflight = ledger.findInFlightDescendants(actionId)
    if (inflight.length === 0) {
      queuedReverts.delete(actionId)
      const res = await revert(actionId, entry.ctx)
      fired.push({ actionId, ok: res.ok, error: res.error })
    }
  }
  return fired
}

/** Queue snapshot for UI. */
export function queueSnapshot() {
  return Array.from(queuedReverts.entries()).map(([actionId, e]) => ({
    actionId, requestedAt: e.requestedAt, actor: e.ctx.actor || 'ceo',
  }))
}

/** Reset for tests only. */
export function _resetQueue() { queuedReverts.clear() }

// ─── Internal helpers ──────────────────────────────────────────────────────

function queueRevert(actionId, ctx) {
  queuedReverts.set(actionId, { ctx, requestedAt: new Date().toISOString() })
}

async function cascadeChildrenFirst(actionId, ctx) {
  // Revert direct children in reverse creation order, then their children
  // recursively via the child's own revert() call.
  const children = ledger.list({ parent_action_id: actionId, limit: 500 })
    .filter(c => !c.reverted_at && c.compensating_action && c.compensating_action.type !== 'none')
  // Newest first so undo order matches "redo in reverse"
  children.sort((a, b) => (a.created_at < b.created_at ? 1 : -1))

  const results = []
  for (const c of children) {
    const r = await revert(c.id, { ...ctx, parentActionId: null })
    results.push({ id: c.id, ok: r.ok, error: r.error })
  }
  return results
}

function buildReverseOfRevert(original) {
  // Reverting the revert should re-apply the original tool call.
  // Only sensible when the original was tool-invocation-shaped.
  if (original.tool_name && original.input) {
    return {
      type: 'invoke_tool',
      tool: original.tool_name,
      input: original.input,
      note: 'reverse-of-revert: re-applies original action',
    }
  }
  return { type: 'none', reason: 'original_not_re_invocable' }
}
