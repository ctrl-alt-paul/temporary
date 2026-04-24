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
import * as authorityService from './authorityService.js'
import * as rationaleService from './rationaleService.js'
import * as settingsService from './settingsService.js'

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
 * @param {string} [input.actor='dex']                  audit-log actor for the PLAN_PROPOSED row.
 *   Default 'dex' preserves existing behaviour for callers that don't set it.
 *   L10's reconcile tick passes 'dex-reconcile' so the cooldown query (which
 *   filters on actor) only sees its own proposals. Without this, the hardcoded
 *   'dex' made the cooldown match any plan proposed by anyone — a lurking
 *   suppression bug.
 * @returns {Object}                                    DraftPlan
 */
export function createPlan({ kind, projectId = null, intent, sessionId, ctx = {}, actor = 'dex' }) {
  if (!sessionId) throw new Error('sessionId required')
  const session = sessionService.getSession(sessionId)
  if (!session) throw new Error('session_not_found')

  const plan = draftPlanBuilder.buildDraftPlan({ kind, projectId, intent, ctx })
  const projectName = projectId ? readProjectName(projectId) : null

  // Settings summary: what defaults/authority Dex used to build the plan —
  // renders above the table so the CEO sees exactly what they're
  // approving. Per phase-e/01 §2 + Gloworm 2.3 retro.
  const settingsSummary = buildSettingsSummary(projectId)

  // Rule-based rationales up-front (synchronous, always available).
  // If plan_rationale_mode is 'cached' or 'fresh', refresh is scheduled
  // as a background task — once it returns, the chat message body is
  // patched in place. CEO never waits for an LLM call to see the plan.
  const ruleBasedMap = new Map(
    plan.tasks.map(t => [t.task_id, rationaleService.__test__.ruleBased(t)]),
  )

  const body = renderPlanMarkdown(plan, {
    projectName,
    settingsSummary,
    rationales: ruleBasedMap,
  })

  const message = sessionService.addMessage(sessionId, {
    role: 'dex',
    body,
    plan_json: JSON.stringify(plan),
    plan_id: plan.id,
    meta_json: JSON.stringify({ kind: plan.kind, intent: plan.intent, settings_summary: settingsSummary }),
  })

  // Background LLM rationale refresh (fire-and-forget). No await.
  if (rationaleService.getMode() !== 'off') {
    rationaleService.generateRationales(plan)
      .then(rationales => {
        if (!rationales || rationales.size === 0) return
        const refreshed = renderPlanMarkdown(plan, {
          projectName, settingsSummary, rationales,
        })
        try {
          // dex_messages has no updated_at column (schema 071) — only body.
          getDb().prepare(
            'UPDATE dex_messages SET body = ? WHERE id = ?',
          ).run(refreshed, message?.id)
        } catch (err) {
          console.warn(`[planService] rationale refresh — message update failed: ${err.message}`)
        }
      })
      .catch(err => console.warn(`[planService] rationale background refresh failed: ${err.message}`))
  }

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
    actor,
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
export async function decidePlan(planId, { action, notes = null, ctx = {} } = {}) {
  if (!VALID_ACTIONS.includes(action)) throw new Error(`Invalid action: ${action}`)
  const plan = getPlan(planId)
  if (!plan) throw new Error('plan_not_found')

  const db = getDb()

  if (action === 'cancel') {
    logAudit(db, 'PLAN_CANCELLED', 'dex_plan', planId, plan.project_id, 'DraftPlan cancelled', { notes }, 'ceo')
    return { status: 'cancelled', plan_id: planId }
  }

  if (action === 'approve_execute' || action === 'approve_hold') {
    // Slice 05 — review plans don't materialise into work_queue; their
    // "tasks" are synthesised specialist invocations, not real schedulable
    // work. On approve_execute, run the review synchronously and post the
    // summary to chat. approve_hold still just logs (no materialise, no run).
    if (plan.kind === 'review' && action === 'approve_execute') {
      return runReviewPlan(plan, planId, db)
    }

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
 * Build the settings summary block the renderer shows above the task
 * table. Reads autonomy mode, per-project slot/buffer settings, and the
 * three Dex authority grants that govern what Dex can do unattended on
 * this project.
 */
function buildSettingsSummary(projectId) {
  const db = getDb()
  const projRow = projectId
    ? db.prepare('SELECT stage, scheduling_slot_min, reschedule_buffer_min, max_reschedule_attempts FROM projects WHERE id = ?').get(projectId) || {}
    : {}
  const autonomyMode = (() => {
    try { return autonomyService.resolveAutonomy({ projectId, action: 'propose_plan' }).mode }
    catch { return 'manual' }
  })()
  const grantsFor = (action) => {
    try { return authorityService.resolve({ action, projectId, role: 'dex' }).resolution === 'auto' }
    catch { return false }
  }
  return {
    autonomyMode,
    slotMin: projRow.scheduling_slot_min ?? Number(settingsService.get('scheduling_slot_min', 15)) ?? 15,
    bufferMin: projRow.reschedule_buffer_min ?? 30,
    maxReschedule: projRow.max_reschedule_attempts ?? 2,
    authority: {
      approve_deliverable: grantsFor('approve_deliverable_when_stage_manual'),
      approve_gate: grantsFor('approve_gate'),
      tier_downgrade: grantsFor('tier_downgrade'),
    },
  }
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
        type: 'invoke_tool',
        tool: 'send_notification',
        input: {
          event_type: 'project.completed',
          severity: 'info',
          project_id: projectId,
          title: 'Project completed',
          // send_notification tool requires `message` (not `body`).
          message: 'All planned tasks are done — see the completion report in chat.',
        },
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

/**
 * Slice 05 — approve_execute on a kind='review' plan runs the review
 * fan-out synchronously (instead of materialising into work_queue) and
 * posts a summary to the originating chat session.
 */
async function runReviewPlan(plan, planId, db) {
  const reviewService = await import('./reviewProjectService.js')
  const summary = await reviewService.reviewProject(plan.project_id, { sessionId: null })

  logAudit(
    db,
    'PLAN_APPROVED',
    'dex_plan',
    planId,
    plan.project_id,
    `Review plan approved and executed`,
    {
      action: 'approve_execute',
      plan_kind: 'review',
      findings_total: summary?.summary?.findings_total ?? 0,
      tasks_created: summary?.summary?.tasks_created ?? 0,
      proposals_created: summary?.summary?.proposals_created ?? 0,
    },
    'ceo',
  )

  // Post a summary message back to whichever session hosted the plan.
  const origRow = db.prepare('SELECT session_id FROM dex_messages WHERE plan_id = ? LIMIT 1').get(planId)
  if (origRow?.session_id && summary?.ok) {
    const s = summary.summary
    const lines = [
      `**Review complete — ${s.project_name || 'project'}**`,
      ``,
      `- Findings: ${s.findings_total}`,
      `- Tasks created: ${s.tasks_created}`,
      `- Proposals filed: ${s.proposals_created}`,
      s.proposals_attached ? `- Evidence attached to existing: ${s.proposals_attached}` : null,
      `- Low-signal skipped: ${s.skipped_low_signal}`,
      s.specialist_errors?.length ? `- Specialist errors: ${s.specialist_errors.length}` : null,
    ].filter(Boolean)
    sessionService.addMessage(origRow.session_id, {
      role: 'dex',
      body: lines.join('\n'),
      meta_json: JSON.stringify({ kind: 'review_summary', plan_id: planId }),
    })
  } else if (origRow?.session_id && !summary?.ok) {
    sessionService.addMessage(origRow.session_id, {
      role: 'dex',
      body: `Review failed: ${summary?.error || 'unknown error'}`,
      meta_json: JSON.stringify({ kind: 'review_error', plan_id: planId }),
    })
  }

  return {
    status: 'approved',
    action: 'approve_execute',
    plan_id: planId,
    review_summary: summary?.summary ?? null,
  }
}

export const __test__ = { VALID_ACTIONS, maybeCreateCompletionMonitor, runReviewPlan }
