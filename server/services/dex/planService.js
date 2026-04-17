/**
 * @module dex/planService
 * §04 plan lifecycle — create (DraftPlan → dex_messages), read (by plan_id),
 * decide (approve/hold/propose/cancel). Materialisation into work_queue rows
 * is handled in the §04 sub-step D materialiser; this service writes the
 * CEO-visible message surface and audit trail.
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §3.3, §4, §10
 */
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import * as sessionService from './sessionService.js'
import * as draftPlanBuilder from './draftPlanBuilder.js'

const VALID_ACTIONS = ['approve_execute', 'approve_hold', 'propose_cheapest', 'propose_fastest', 'cancel']

/**
 * Build a DraftPlan for the given kind + intent and persist it to a Dex
 * message on the given session. Returns the full plan (parsed).
 *
 * Idempotency: a new uuid is generated each call; multiple createPlan calls
 * with the same intent produce distinct plans. Callers that need dedupe
 * (e.g. "don't propose the same thing twice in a minute") enforce it
 * upstream.
 *
 * @param {Object} input
 * @param {string} input.kind                           plan kind (§04 §3.1)
 * @param {string|null} input.projectId
 * @param {{intent: string, params: object}} input.intent
 * @param {string} input.sessionId                      dex_sessions.id to post to
 * @param {Object} [input.ctx]                          passed into the builder (role, pinnedOverride, optimize)
 * @returns {Object}                                    DraftPlan
 */
export function createPlan({ kind, projectId = null, intent, sessionId, ctx = {} }) {
  if (!sessionId) throw new Error('sessionId required')
  const session = sessionService.getSession(sessionId)
  if (!session) throw new Error('session_not_found')

  const plan = draftPlanBuilder.buildDraftPlan({ kind, projectId, intent, ctx })
  const body = renderPlanPlaceholderBody(plan)

  sessionService.addMessage(sessionId, {
    role: 'dex',
    body,
    plan_json: JSON.stringify(plan),
    plan_id: plan.id,
    meta_json: JSON.stringify({ kind: plan.kind, intent: plan.intent }),
  })

  logAudit(
    getDb(),
    'PLAN_PROPOSED',
    'dex_plan',
    plan.id,
    projectId,
    `DraftPlan proposed (${plan.kind})`,
    { kind, intent, tasks: plan.tasks.length, session_id: sessionId },
    'dex',
  )
  return plan
}

/**
 * Look up a DraftPlan by plan id. Returns null if not found.
 *
 * @param {string} planId
 * @returns {Object|null}
 */
export function getPlan(planId) {
  if (!planId) return null
  const row = getDb().prepare('SELECT * FROM dex_messages WHERE plan_id = ? LIMIT 1').get(planId)
  if (!row || !row.plan_json) return null
  try {
    return JSON.parse(row.plan_json)
  } catch {
    return null
  }
}

/**
 * Apply a CEO decision to a plan.
 *
 * - approve_execute / approve_hold: audit-only for now; materialisation wired
 *   in sub-step D. Returns the plan id and a flag so callers can detect the
 *   stub state during the transition.
 * - propose_cheapest / propose_fastest: build a fresh DraftPlan with the
 *   optimize hint and post it to the same session. Returns the new plan.
 * - cancel: audit only.
 *
 * @param {string} planId
 * @param {{action: string, notes?: string, ctx?: object}} input
 * @returns {Object}                                    shape depends on action
 */
export function decidePlan(planId, { action, notes = null, ctx = {} } = {}) {
  if (!VALID_ACTIONS.includes(action)) throw new Error(`Invalid action: ${action}`)
  const plan = getPlan(planId)
  if (!plan) throw new Error('plan_not_found')

  const db = getDb()

  if (action === 'cancel') {
    logAudit(db, 'PLAN_CANCELLED', 'dex_plan', planId, plan.project_id, 'DraftPlan cancelled', { notes }, 'ceo')
    return { status: 'cancelled', plan_id: planId }
  }

  if (action === 'approve_execute' || action === 'approve_hold') {
    logAudit(
      db,
      'PLAN_APPROVED',
      'dex_plan',
      planId,
      plan.project_id,
      `DraftPlan approved (${action})`,
      { action, notes },
      'ceo',
    )
    // Materialisation (work_queue rows) lands in sub-step D. Return the shape
    // the chat UI will see now so the contract is stable.
    return {
      status: 'approved',
      action,
      plan_id: planId,
      materialised: false,
      note: 'materialisation wired in sub-step D',
    }
  }

  // propose_cheapest / propose_fastest
  const optimize = action === 'propose_cheapest' ? 'cheapest' : 'fastest'
  const newPlan = draftPlanBuilder.buildDraftPlan({
    kind: plan.kind,
    projectId: plan.project_id,
    intent: plan.intent,
    ctx: { ...ctx, optimize },
  })

  // Post the new plan to the same session as the original.
  const origRow = db.prepare('SELECT session_id FROM dex_messages WHERE plan_id = ? LIMIT 1').get(planId)
  if (origRow?.session_id) {
    sessionService.addMessage(origRow.session_id, {
      role: 'dex',
      body: renderPlanPlaceholderBody(newPlan),
      plan_json: JSON.stringify(newPlan),
      plan_id: newPlan.id,
      meta_json: JSON.stringify({
        kind: newPlan.kind,
        intent: newPlan.intent,
        reproposed_from: planId,
        optimize,
      }),
    })
  }

  logAudit(
    db,
    'PLAN_REPROPOSED',
    'dex_plan',
    newPlan.id,
    plan.project_id,
    `DraftPlan reproposed (${optimize}) from ${planId}`,
    { optimize, previous_plan_id: planId, notes },
    'dex',
  )
  return { status: 'reproposed', plan: newPlan, optimize, previous_plan_id: planId }
}

/**
 * Short placeholder rendering used until sub-step C ships the full chat
 * template. Gives the UI something coherent to display in the meantime.
 */
function renderPlanPlaceholderBody(plan) {
  const kind = plan.kind
  const n = plan.tasks.length
  const duration = plan.aggregates?.total_duration_min ?? 0
  const cost = plan.aggregates?.total_cost_usd ?? 0
  return `Plan (${kind}): ${n} task(s), est ${duration}m, $${cost.toFixed(2)}.`
}

export const __test__ = { VALID_ACTIONS, renderPlanPlaceholderBody }
