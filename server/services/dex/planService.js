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
import * as planMaterialiser from './planMaterialiser.js'
import { renderPlanMarkdown } from './planRenderer.js'
import * as monitorService from './monitorService.js'
import * as autonomyService from './autonomyService.js'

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
  const projectName = projectId ? readProjectName(projectId) : null
  const body = renderPlanMarkdown(plan, { projectName })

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
    {
      kind,
      intent,
      project_name: projectName,
      task_count: plan.tasks.length,
      total_cost_usd: plan.aggregates?.total_cost_usd ?? 0,
      total_duration_min: plan.aggregates?.total_duration_min ?? 0,
      session_id: sessionId,
    },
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
    const result = planMaterialiser.materialisePlan(plan, { action, actor: 'ceo' })
    // Firing order: materialise first so we can surface first_start in the
    // PLAN_APPROVED metadata for the §05 template (which expects first_start).
    const firstStart = action === 'approve_execute'
      ? new Date().toISOString()
      : (plan.tasks?.[0]?.scheduled_at || null)
    logAudit(
      db,
      'PLAN_APPROVED',
      'dex_plan',
      planId,
      plan.project_id,
      `DraftPlan approved (${action})`,
      {
        action,
        notes,
        first_start: firstStart,
        task_count: plan.tasks.length,
      },
      'ceo',
    )

    // Auto-create a project_completion monitor in continuous / autonomous
    // mode so Dex proactively reports on completion + fires the enhancement
    // proposal flow without CEO having to ask (Gloworm bug 11 fix). Manual
    // / supervised modes skip this — CEO is driving and will ask themselves.
    if (action === 'approve_execute' && plan.project_id) {
      maybeCreateCompletionMonitor(plan.project_id, planId)
    }

    return {
      status: 'approved',
      action,
      plan_id: planId,
      materialisation: result,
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
    const projectName = newPlan.project_id ? readProjectName(newPlan.project_id) : null
    sessionService.addMessage(origRow.session_id, {
      role: 'dex',
      body: renderPlanMarkdown(newPlan, { projectName }),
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

function readProjectName(projectId) {
  const row = getDb().prepare('SELECT name FROM projects WHERE id = ?').get(projectId)
  return row?.name ?? null
}

/**
 * Create a project_completion monitor on plan approval in autonomous /
 * continuous mode. Idempotent: if an active monitor already exists for the
 * project, no-op. Expires in 14 days so stale monitors self-clean.
 */
function maybeCreateCompletionMonitor(projectId, planId) {
  try {
    const mode = autonomyService.resolveAutonomy({ projectId, action: 'monitor_completion' }).mode
    if (mode !== 'autonomous' && mode !== 'continuous') return

    const existing = getDb().prepare(
      `SELECT id FROM dex_monitors
       WHERE project_id = ? AND kind = 'project_completion' AND status = 'active'
       LIMIT 1`,
    ).get(projectId)
    if (existing) return

    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
    monitorService.create({
      kind: 'project_completion',
      project_id: projectId,
      condition: { plan_id: planId },
      action: {
        type: 'sequence',
        steps: [
          {
            tool: 'send_notification',
            input: {
              event_type: 'project.completed',
              severity: 'info',
              project_id: projectId,
              title: 'Project completed',
              body: 'All planned tasks are done — see the completion report in chat.',
            },
          },
        ],
      },
      fires_on: 'once',
      expires_at: expiresAt,
      label: '[system] project_completion (auto-created on plan approval)',
      created_by: 'dex',
    })
  } catch (err) {
    console.warn(`[planService] maybeCreateCompletionMonitor failed for project ${projectId}: ${err.message}`)
  }
}

export const __test__ = { VALID_ACTIONS, maybeCreateCompletionMonitor }
