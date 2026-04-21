/**
 * @module dex/draftPlanBuilder
 * §04 DraftPlan construction — turns a kind + project + params into a
 * structured plan the chat UI renders as a dry-run brief. Each task passes
 * through tierResolverPhaseE.resolve() so the brief shows the exact engine,
 * tier, and signals the dispatcher will use at run time.
 *
 * Sync, side-effect-free builder. API endpoints (§10) persist the returned
 * plan onto dex_messages.plan_json and dex_messages.plan_id. Materialisation
 * (§5) is a separate service invoked on CEO approval.
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §3, §4, §9
 */
import { randomUUID } from 'crypto'
import { getDb } from '../../db/sqlite.js'
import * as tierResolverPhaseE from './tierResolverPhaseE.js'
import * as phaseEFlags from './phaseEFlags.js'
import * as scheduleMath from './scheduleMathService.js'
import * as settings from './settingsService.js'
import * as creditsForecast from '../creditsForecastService.js'
import { roleForDepartment } from '../../constants/specialistMap.js'

const DEFAULT_SLOT_MIN = 15

/**
 * Resolve the slot-min floor for a project: per-project override first, then
 * the global dex_setting, then the default 15. Exposed for tests.
 */
export function resolveSlotMin(projectId) {
  if (projectId) {
    const row = getDb().prepare('SELECT scheduling_slot_min FROM projects WHERE id = ?').get(projectId)
    const v = Number(row?.scheduling_slot_min)
    if (Number.isFinite(v) && v > 0) return v
  }
  const global = Number(settings.get('scheduling_slot_min', DEFAULT_SLOT_MIN))
  return Number.isFinite(global) && global > 0 ? global : DEFAULT_SLOT_MIN
}

/**
 * @typedef {'completion'|'stage'|'scheduled'|'review'|'research'|'validation'|'feasibility'} PlanKind
 *
 * @typedef {Object} DraftPlanTask
 * @property {string} task_id
 * @property {string} title
 * @property {Object} decision                       DecisionDraft from tierResolverPhaseE
 * @property {number} estimated_duration_min
 * @property {number} estimated_cost_usd
 * @property {string|null} scheduled_at
 * @property {string|null} block_end
 *
 * @typedef {Object} DraftPlanAggregates
 * @property {number} total_cost_usd
 * @property {number} total_duration_min
 * @property {number} worst_case_duration_min
 * @property {number} budget_pct_after
 * @property {Record<string, number>} credits_required_by_provider
 * @property {{1: number, 2: number, 3: number}} tier_distribution
 *
 * @typedef {Object} DraftPlan
 * @property {string} id
 * @property {PlanKind} kind
 * @property {string|null} project_id
 * @property {{intent: string, params: object}} intent
 * @property {DraftPlanTask[]} tasks
 * @property {DraftPlanAggregates} aggregates
 * @property {string[]} risks
 * @property {Array<{label: string, action: string}>} options
 * @property {string} created_at
 */

/** All kinds the builder accepts. */
const VALID_KINDS = ['completion', 'stage', 'scheduled', 'review', 'research', 'validation', 'feasibility']

/** Task statuses considered "remaining" for completion / stage kinds. */
export const REMAINING_STATUSES = ['queued', 'scheduled', 'paused', 'paused_quality_floor', 'paused_credits']

/** Canonical pipeline stage order. Tasks later in the array depend on tasks
 *  earlier in the array, so plans must sequence stages in this order.
 *  Sort ties inside a stage use tasks.sort_order (the order tasks were
 *  created by the spec pass). Fixes the Gloworm 2.0 bug where QA was
 *  ordered before Publish and build-before-design. */
const STAGE_ORDER = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
const STAGE_INDEX = new Map(STAGE_ORDER.map((s, i) => [s, i]))

// DEPARTMENT_ROLE_MAP moved to server/constants/specialistMap.js so the
// tier resolver, rationale service, task meta endpoint and UI all read
// from one place. Imported lazily to avoid reshuffling module order.

/** Approve options shown to CEO for execution-kind plans (§4.1). */
const APPROVE_OPTIONS = [
  { label: 'Approve and begin', action: 'approve_execute' },
  { label: 'Approve and hold for my go', action: 'approve_hold' },
  { label: 'Propose cheapest path', action: 'propose_cheapest' },
  { label: 'Propose fastest path', action: 'propose_fastest' },
  { label: 'Cancel', action: 'cancel' },
]

/** Read-only kinds — no approve buttons (§9). */
const FEASIBILITY_OPTIONS = [
  { label: 'Close', action: 'cancel' },
]

/** Fallback task durations (minutes) when tasks.estimated_duration_min is null. */
const TASK_TYPE_DEFAULT_DURATION = {
  scaffolding: 5, feature: 10, integration: 15, wireframe: 12, readme: 5,
  assessment: 10, launch: 10, spec: 8, 'task-sizing': 4, 'visual-system': 10,
  'test-report': 8, deploy: 10,
}

/**
 * Build a DraftPlan. Pure read — no DB writes, no notifications.
 *
 * @param {Object} input
 * @param {PlanKind} input.kind
 * @param {string|null} input.projectId
 * @param {{intent: string, params: object}} input.intent
 * @param {Object} [input.ctx]                           passed into tier resolver (role, pinnedOverride)
 * @returns {DraftPlan}
 */
export function buildDraftPlan({ kind, projectId = null, intent, ctx = {} }) {
  if (!phaseEFlags.isEnabled(phaseEFlags.FLAGS.PLANNER_ENABLED)) {
    throw new Error('DraftPlan builder disabled (phase_e.planner.enabled=false)')
  }
  if (!VALID_KINDS.includes(kind)) throw new Error(`Invalid plan kind: ${kind}`)
  if (!intent || !intent.intent) throw new Error('intent.intent required')

  const tasks = selectTasksForKind({ kind, projectId, params: intent.params ?? {} })
  const slotMin = resolveSlotMin(projectId)
  const planTasks = tasks.map(task => buildPlanTask(task, ctx, slotMin))

  const scheduleWarnings = ctx.schedule?.start_at
    ? applySchedule(planTasks, ctx.schedule, slotMin)
    : []

  const aggregates = buildAggregates(planTasks, projectId, slotMin)
  const risks = [...deriveRisks(planTasks, aggregates), ...scheduleWarnings]
  const options = kind === 'feasibility' ? FEASIBILITY_OPTIONS : APPROVE_OPTIONS

  return {
    id: randomUUID(),
    kind,
    project_id: projectId,
    intent,
    tasks: planTasks,
    aggregates,
    risks,
    options,
    created_at: new Date().toISOString(),
  }
}

/**
 * Populate scheduled_at + block_end on each plan task by running slot math.
 * Mutates planTasks in place. Returns any warnings (window / deadline
 * overrun) as strings so they can be merged into the risks list.
 */
function applySchedule(planTasks, schedule, slotMin) {
  if (planTasks.length === 0) return []
  const { blocks, warnings } = scheduleMath.computeBlocks({
    startAt: schedule.start_at,
    tasks: planTasks.map(t => ({
      task_id: t.task_id,
      estimated_duration_min: t.estimated_duration_min,
    })),
    packMode: schedule.pack_mode,
    slotMin,
    constraints: {
      window_hours: schedule.window_hours,
      deadline: schedule.deadline,
      working_hours: schedule.working_hours,
      skip_weekends: schedule.skip_weekends,
      exclude: schedule.exclude,
    },
  })
  const byTask = new Map(blocks.map(b => [b.task_id, b]))
  for (const pt of planTasks) {
    const block = byTask.get(pt.task_id)
    if (block) {
      pt.scheduled_at = block.scheduled_at
      pt.block_end = block.block_end
    }
  }
  return warnings
}

// ─── Task selection per kind ──────────────────────────────────────────────

/**
 * Pick the task rows relevant to a plan kind. Exposed for testing.
 *
 * @param {Object} input
 * @param {PlanKind} input.kind
 * @param {string|null} input.projectId
 * @param {Object} input.params
 * @returns {Object[]}                                   raw task rows
 */
export function selectTasksForKind({ kind, projectId, params }) {
  const needsProject = new Set(['completion', 'stage', 'scheduled', 'review', 'feasibility'])
  if (needsProject.has(kind) && !projectId) {
    throw new Error(`kind=${kind} requires projectId`)
  }
  switch (kind) {
    case 'completion':
    case 'feasibility':
      return listRemainingTasks(projectId)
    case 'stage': {
      const stage = params?.stage || readCurrentStage(projectId)
      return listRemainingTasks(projectId).filter(t => t.stage === stage)
    }
    case 'scheduled':
      return listRemainingTasks(projectId)
    case 'review':
      return synthesiseReviewTasks(projectId)
    case 'research':
    case 'validation':
      // Tasks synthesised by Dex tools in Group 3 (§10). Sub-step A returns
      // the empty shell so the chat brief renders a "coming soon" note.
      return []
    default:
      return []
  }
}

/**
 * Synthesise one virtual plan-task per review specialist so the DraftPlan
 * chat brief shows the cost envelope up front. These aren't real tasks
 * rows — they flow through buildPlanTask with a role_override so the tier
 * resolver picks the right specialist without needing a department
 * mapping (stitch has no department in DEPARTMENT_ROLE_MAP).
 * §5.1 roster: Stitch, Rift, Nova, Echo.
 */
function synthesiseReviewTasks(projectId) {
  const specialists = [
    { role: 'stitch', label: 'Stitch', duration: 15 },
    { role: 'rift',   label: 'Rift',   duration: 15 },
    { role: 'nova',   label: 'Nova',   duration: 15 },
    { role: 'echo',   label: 'Echo',   duration: 10 },
  ]
  const now = new Date().toISOString()
  return specialists.map((s, idx) => ({
    id: `review-${projectId}-${s.role}`,
    project_id: projectId,
    title: `Review by ${s.label}`,
    stage: 'review',
    status: 'queued',
    task_type: 'review',
    department_id: null,
    role_override: s.role,
    estimated_duration_min: s.duration,
    sort_order: idx,
    created_at: now,
  }))
}

function listRemainingTasks(projectId) {
  const placeholders = REMAINING_STATUSES.map(() => '?').join(',')
  const rows = getDb().prepare(`
    SELECT * FROM tasks
    WHERE project_id = ? AND status IN (${placeholders})
  `).all(projectId, ...REMAINING_STATUSES)
  // Order tasks by pipeline stage first, then by sort_order within stage.
  // sort_order is set by the spec pass; fall back to created_at. Alphabetical
  // ordering (the old behaviour) ran build before design and QA before launch.
  return rows.sort((a, b) => {
    const sa = STAGE_INDEX.has(a.stage) ? STAGE_INDEX.get(a.stage) : 999
    const sb = STAGE_INDEX.has(b.stage) ? STAGE_INDEX.get(b.stage) : 999
    if (sa !== sb) return sa - sb
    const oa = a.sort_order ?? 999999
    const ob = b.sort_order ?? 999999
    if (oa !== ob) return oa - ob
    return (a.created_at || '').localeCompare(b.created_at || '')
  })
}

function readCurrentStage(projectId) {
  const row = getDb().prepare('SELECT stage FROM projects WHERE id = ?').get(projectId)
  return row?.stage || 'build'
}

// ─── Per-task plan shape ──────────────────────────────────────────────────

function buildPlanTask(task, ctx, slotMin) {
  const role = task.role_override || roleForDepartment(task.department_id)
  const decision = tierResolverPhaseE.resolve(task, { role, ...ctx })
  // estimated_duration_min comes from the task row (LLM-set) with a fallback
  // per task_type. Enforce the slot floor at plan time so the chat brief
  // matches what the scheduler will actually allocate (Gloworm showed "10m"
  // tasks packed into 15m slots → schedule drift).
  const raw = task.estimated_duration_min ?? TASK_TYPE_DEFAULT_DURATION[task.task_type] ?? 10
  const duration = Math.max(raw, slotMin)
  // Embed the resolved role + task_type on the plan task AND on the
  // decision itself so rationaleService / planRenderer can surface the
  // specialist name + cache-key accurately without re-plumbing the
  // context. The resolver's output doesn't include these.
  decision.role = role
  return {
    task_id: task.id,
    title: task.title,
    stage: task.stage || null,
    task_type: task.task_type || null,
    role,
    decision,
    estimated_duration_min: duration,
    estimated_cost_usd: decision.chosen?.expected_cost_usd ?? 0,
    scheduled_at: null,
    block_end: null,
  }
}

// ─── Aggregate math ───────────────────────────────────────────────────────

function buildAggregates(planTasks, projectId, slotMin) {
  const total_cost_usd = planTasks.reduce((s, t) => s + (t.estimated_cost_usd || 0), 0)
  // Aggregate duration uses the same slot-min floor per task so the header
  // "Tasks (7, est 72m …)" can't under-report the real schedule.
  const total_duration_min = planTasks.reduce(
    (s, t) => s + Math.max(t.estimated_duration_min || 0, slotMin),
    0,
  )
  // Worst case assumes 30% retry overhead — heuristic until §11 lands real
  // per-tier retry telemetry.
  const worst_case_duration_min = Math.ceil(total_duration_min * 1.3)
  const budget_pct_after = projectId ? computeBudgetPctAfter(projectId, total_cost_usd) : 0
  const credits_required_by_provider = countProviders(planTasks)
  const tier_distribution = countTiers(planTasks)
  return {
    total_cost_usd,
    total_duration_min,
    worst_case_duration_min,
    budget_pct_after,
    credits_required_by_provider,
    tier_distribution,
  }
}

function computeBudgetPctAfter(projectId, addedCost) {
  const row = getDb().prepare('SELECT total_cost_usd FROM projects WHERE id = ?').get(projectId)
  const current = row?.total_cost_usd ?? 0
  // No project-level budget ceiling column exists today — Phase E §11 adds one.
  // Until then, surface the relative bump over current spend as a risk signal
  // rather than an absolute budget pct (hence "pct_after" is labelled in the
  // render as "project spend bump").
  if (current === 0 && addedCost === 0) return 0
  if (current === 0) return 100
  return Math.round(((current + addedCost) / current - 1) * 100)
}

function countProviders(planTasks) {
  const counts = {}
  for (const t of planTasks) {
    const provider = inferProvider(t.decision?.chosen?.engine, t.decision?.chosen?.model)
    counts[provider] = (counts[provider] || 0) + 1
  }
  return counts
}

function countTiers(planTasks) {
  const dist = { 1: 0, 2: 0, 3: 0 }
  for (const t of planTasks) {
    const tier = t.decision?.chosen?.tier
    if (tier === 1 || tier === 2 || tier === 3) dist[tier] += 1
  }
  return dist
}

function inferProvider(engine, model) {
  if (!engine) return 'unknown'
  if (engine.startsWith('claude')) return 'claude'
  if (engine === 'cursor') return 'cursor'
  if (engine === 'codex') return 'openai'
  if (engine === 'openclaw') {
    if (model?.startsWith('gpt') || model?.startsWith('codex')) return 'openai'
    if (model?.startsWith('claude')) return 'claude'
    return 'openclaw'
  }
  return engine
}

// ─── Risks ────────────────────────────────────────────────────────────────

function deriveRisks(planTasks, aggregates) {
  const risks = []

  const floorTasks = planTasks.filter(t =>
    t.decision?.chosen?.tier != null &&
    t.decision?.effective_floor != null &&
    t.decision.chosen.tier === t.decision.effective_floor,
  )
  if (floorTasks.length > 0) {
    risks.push(`${floorTasks.length} task(s) at tier floor — no room to downgrade if credits tighten`)
  }

  for (const t of planTasks) {
    if (t.decision?.veto) {
      risks.push(`Task "${t.title}" has pre-computed veto: ${t.decision.veto.triggered_signal}`)
    }
  }

  if (planTasks.length > 0 && aggregates.total_cost_usd === 0) {
    risks.push('Cost estimates pending (§11) — totals shown as $0.00')
  }

  if (aggregates.budget_pct_after > 20) {
    risks.push(`Plan increases project spend by ~${aggregates.budget_pct_after}%`)
  }

  risks.push(...deriveCreditsPressureRisks(planTasks))

  return risks
}

/**
 * For each scheduled task, consult creditsForecast.projectAt() at the
 * task's scheduled_at. Flag a credits-pressure risk when the projected
 * provider utilization is ≥ credits_plan_risk_pct (default 85 = 15%
 * remaining). Reset-in-window is a relief signal and suppresses the
 * flag. §11 §5 / slice-04 §5.
 */
function deriveCreditsPressureRisks(planTasks) {
  const scheduled = planTasks.filter(t => t.scheduled_at)
  if (scheduled.length === 0) return []
  const threshold = Number(settings.get('credits_plan_risk_pct', 85)) || 85

  const risks = []
  for (const t of scheduled) {
    const provider = inferProvider(t.decision?.chosen?.engine, t.decision?.chosen?.model)
    if (!provider || provider === 'unknown') continue
    const f = creditsForecast.projectAt(provider, t.scheduled_at)
    if (f.resets_in_window) continue
    if (f.projected_utilization_pct == null) continue
    if (f.projected_utilization_pct >= threshold) {
      const remaining = Math.max(0, 100 - f.projected_utilization_pct).toFixed(0)
      risks.push(
        `Credits pressure: "${t.title}" scheduled when ${provider} is forecast`
        + ` at ${f.projected_utilization_pct.toFixed(0)}% utilization (~${remaining}% remaining)`,
      )
    }
  }
  return risks
}
