/**
 * @module dex/tierResolverPhaseE
 * §03 multi-signal tier resolver for orchestrated runs. Returns a DecisionDraft
 * per §03 §6 that the decision-record writer persists onto the attempt row.
 *
 * Runs shadow to the legacy tierResolver.resolveTier (which still serves
 * subAgentInvocation). Wired into runTask behind `phase_e.tier_resolver.enabled`.
 *
 * Decision order (§03 §5):
 *   role_default → task_type_modifier → complexity → brief_signals
 *   → effective_floor lift → budget pressure → credits+fallback
 *   → prior-failure upgrade → pin → concrete engine/model
 *
 * Columns added in later migrations (074 complexity_bucket, 076 brief_signals_json,
 * 077 default_tier/min_viable_tier_json) are read defensively — absent values
 * fall back to role defaults. The resolver works end-to-end with only migration
 * 073 applied.
 *
 * Spec: docs/dex/phase-e/03-tier-resolution.md
 */
import { getDb } from '../../db/sqlite.js'
import * as agentConfigService from '../agentConfigService.js'
import * as budgetGate from './gates/budgetGate.js'
import { getStageSetting } from '../stageSettings/read.js'

/** @typedef {1|2|3} Tier */

/** Task-type modifier table (§03 §3). Positive = cheaper (higher tier #). */
const TASK_TYPE_MODIFIER = {
  scaffolding: +1,
  feature: 0,
  integration: -1,
  wireframe: 0,
  readme: +1,
  assessment: +1,
  launch: +1,
  spec: -1,
  'task-sizing': 0,
  'visual-system': 0,
  'test-report': +1,
  deploy: 0,
}

/** Brief-signal keyword patterns (§03 §4). */
const BRIEF_SIGNAL_PATTERNS = {
  production: /(production|payments|auth|security|compliance|hipaa|pci)/i,
  realtime: /(performance critical|real-time|real time|low-latency|low latency)/i,
  prototype: /(prototype|poc|proof of concept|spike|throwaway|demo only)/i,
  personal: /(personal|local only|my use only)/i,
}

/** Default role when task has no explicit agent assignment (§03 §10). */
const DEFAULT_ROLE = 'stride'

/**
 * Multi-signal tier resolution for orchestrated mode.
 *
 * @param {Object} task                         task row (id, project_id, task_type, engine_override, model_override, stage, priority)
 * @param {Object} ctx
 * @param {string} [ctx.role]                   agent key ('stride', 'knox', ...) — defaults to stride
 * @param {string} [ctx.caller]                 'dex' | `specialist:<name>`
 * @param {Object|null} [ctx.pinnedOverride]    { engine, model, scope } from CEO chat pin
 * @param {Object} [opts]
 * @param {boolean} [opts.forecast]             if true, use forecast-mode credits (§03 §11)
 * @param {string} [opts.at_time]               ISO dispatch time for forecast mode
 * @returns {import('./decisionRecordWriter.js').DecisionRecord['chosen'] extends infer _ ? Object : never}
 */
export function resolve(task, ctx = {}, opts = {}) {
  if (!task?.id) throw new Error('tierResolverPhaseE.resolve: task.id required')

  const role = ctx.role || DEFAULT_ROLE
  const signals = collectSignals(task, role, ctx, opts)
  const rationale = []
  const alternatives = []
  const signalsConsidered = []

  // Step 1 — role default
  let candidate = signals.role_default_tier
  signalsConsidered.push('role_default')
  rationale.push(`Role default (${role}): tier-${candidate}`)

  // Step 2 — task type modifier
  const taskTypeMod = TASK_TYPE_MODIFIER[task.task_type] ?? 0
  if (taskTypeMod !== 0) {
    candidate = clampTier(candidate + taskTypeMod)
    signalsConsidered.push('task_type_modifier')
    rationale.push(`Task type '${task.task_type}': ${taskTypeMod > 0 ? '+' : ''}${taskTypeMod} → tier-${candidate}`)
  }

  // Step 3 — complexity hint (migration 074)
  if (signals.complexity_bucket) {
    const complexityMod = signals.complexity_bucket === 'L' ? -1 : signals.complexity_bucket === 'S' ? +1 : 0
    if (complexityMod !== 0) {
      candidate = clampTier(candidate + complexityMod)
      signalsConsidered.push('complexity')
      rationale.push(`Complexity '${signals.complexity_bucket}': ${complexityMod > 0 ? '+' : ''}${complexityMod} → tier-${candidate}`)
    }
  }

  // Step 4 — brief signals (migration 076)
  if (signals.brief_modifier !== 0) {
    candidate = clampTier(candidate + signals.brief_modifier)
    signalsConsidered.push('brief_signals')
    rationale.push(`Brief signal '${signals.brief_signal_label}': ${signals.brief_modifier > 0 ? '+' : ''}${signals.brief_modifier} → tier-${candidate}`)
  }

  // Step 5+6 — effective floor
  const effectiveFloor = signals.effective_floor
  signalsConsidered.push('effective_floor')
  if (candidate > effectiveFloor) {
    alternatives.push({ tier: candidate, rejected_because: `below floor tier-${effectiveFloor}` })
    candidate = effectiveFloor
    rationale.push(`Effective floor tier-${effectiveFloor} applied — candidate lifted up to floor`)
  }

  // Step 7 — budget pressure
  const budgetGateState = signals.budget_state.gate
  if (budgetGateState === 'throttle') {
    signalsConsidered.push('budget_throttle')
    rationale.push(`Budget throttle active — forcing cheapest tier within floor`)
    candidate = effectiveFloor // cheapest within floor
  } else if (budgetGateState === 'stop') {
    signalsConsidered.push('budget_stop')
    rationale.push(`Budget stop reached — escalating`)
    return buildDraft({
      signals,
      chosen: null,
      candidate,
      alternatives,
      rationale,
      signalsConsidered,
      veto: { triggered_signal: 'budget_stop', proposed_tier: candidate, floor: effectiveFloor, resolution: null, resolved_by: null },
      confidence: 'high',
      pinnedOverride: ctx.pinnedOverride ?? null,
    })
  } else if (budgetGateState === 'warn') {
    signalsConsidered.push('budget_warn')
    rationale.push(`Budget warn — preferring cheaper within floor`)
    candidate = effectiveFloor
  }

  // Step 8 — credits check + fallback
  const ladderPick = pickFromLadder(role, candidate, signals.credits_state)
  if (!ladderPick) {
    signalsConsidered.push('credits_exhausted')
    rationale.push(`All tiers for role '${role}' exhausted credits — pausing`)
    return buildDraft({
      signals,
      chosen: null,
      candidate,
      alternatives,
      rationale,
      signalsConsidered,
      veto: { triggered_signal: 'credits_exhausted', proposed_tier: candidate, floor: effectiveFloor, resolution: null, resolved_by: null },
      confidence: 'high',
      pinnedOverride: ctx.pinnedOverride ?? null,
    })
  }
  if (ladderPick.used_fallback) {
    signalsConsidered.push('credits_fallback')
    rationale.push(`Primary provider low on credits — fell back to ${ladderPick.engine}/${ladderPick.model ?? '—'}`)
  } else {
    signalsConsidered.push('credits')
  }
  if (ladderPick.tier !== candidate) {
    alternatives.push({ tier: candidate, rejected_because: 'credits exhausted at that tier' })
    candidate = ladderPick.tier
    rationale.push(`Credits forced drop to tier-${candidate}`)
  }

  // Step 9 — prior-failure auto-upgrade
  if (signals.should_upgrade_prior_failure && candidate > 1) {
    alternatives.push({ tier: candidate, rejected_because: 'prior failures at this tier' })
    candidate = clampTier(candidate - 1)
    signalsConsidered.push('prior_failure_upgrade')
    rationale.push(`Prior-failure telemetry → upgrade to tier-${candidate}`)
  }

  // Step 10 — task pin / CEO pin
  const pin = resolvePin(task, ctx.pinnedOverride)
  let chosenEngine = ladderPick.engine
  let chosenModel = ladderPick.model
  let pinnedTier = null
  if (pin) {
    chosenEngine = pin.engine
    chosenModel = pin.model
    pinnedTier = inferTierFromLadder(role, pin.engine, pin.model)
    signalsConsidered.push(pin.source)
    rationale.push(`Pin applied (${pin.source}): ${pin.engine}${pin.model ? `/${pin.model}` : ''}${pinnedTier ? ` (tier-${pinnedTier})` : ' (tier unknown)'}`)
    // Floor-breach on the pin is caught by the specialist veto (§01 §3), not here.
  }

  // Step 11 — concrete engine/model already resolved above
  // Step 12 — quality-floor veto: specialist-side check runs in runDecision

  return buildDraft({
    signals,
    chosen: {
      tier: pin ? pinnedTier : candidate,
      engine: chosenEngine,
      model: chosenModel,
      expected_cost_usd: null, // §11 work
    },
    candidate,
    alternatives,
    rationale,
    signalsConsidered,
    veto: null,
    confidence: deriveConfidence(signals, pin),
    pinnedOverride: ctx.pinnedOverride ?? null,
  })
}

// ─── Signal collection ─────────────────────────────────────────────────────

function collectSignals(task, role, _ctx, _opts) {
  const db = getDb()
  const project = task.project_id
    ? db.prepare('SELECT id, min_tier_override, tech_stack FROM projects WHERE id = ?').get(task.project_id)
    : null
  const stageSetting = (task.project_id && task.stage)
    ? db.prepare('SELECT min_tier_override FROM project_stage_settings WHERE project_id = ? AND stage = ?').get(task.project_id, task.stage)
    : null

  const agentCfg = agentConfigService.get(role)
  const tiers = agentCfg?.tiers || []
  const role_default_tier = readDefaultTier(agentCfg, tiers)
  const role_floor = readRoleFloor(agentCfg, task.task_type)

  const effective_floor = Math.min(
    role_floor,
    stageSetting?.min_tier_override ?? 3,
    project?.min_tier_override ?? 3,
  ) || 3
  // NOTE: lower tier number = more-capable; "floor" is the MIN tier number allowed
  // (most capable floor). max(all floors on "min tier capable") = min of the tier numbers.

  const complexity_bucket = readComplexityBucket(task.id)
  const { brief_modifier, brief_signal_label, brief_production } = readBriefSignals(project)

  const effective_floor_with_brief = brief_production
    ? Math.min(effective_floor, 2) // production forces tier-2 floor
    : effective_floor

  const budget_state = probeBudgetGateSync(task.project_id)
  const credits_state = probeCreditsState()
  const attempts = db.prepare('SELECT COUNT(*) as c FROM task_run_attempts WHERE task_id = ?').get(task.id)
  const attemptCount = attempts?.c ?? 0
  const should_upgrade_prior_failure = attemptCount >= 2

  return {
    role_default_tier,
    role_floor,
    effective_floor: effective_floor_with_brief,
    complexity_bucket,
    brief_modifier,
    brief_signal_label,
    budget_state,
    credits_state,
    should_upgrade_prior_failure,
    attempt_count: attemptCount,
  }
}

function readDefaultTier(agentCfg, tiers) {
  // Migration 077 will add agent_config.default_tier. Until then, use tiers[0].tier
  // (ladders are already ordered premium → cheap).
  if (agentCfg?.default_tier != null) return clampTier(agentCfg.default_tier)
  if (tiers.length > 0) return clampTier(tiers[0].tier)
  return 2
}

function readRoleFloor(agentCfg, taskType) {
  // Migration 077 adds min_viable_tier_json. Until then, fall back to
  // task_type_caps_json (existing column — different semantics but usable as
  // a ceiling for downgrade safety).
  const mvt = agentCfg?.min_viable_tier_json
  if (mvt && typeof mvt === 'object' && taskType in mvt) return clampTier(mvt[taskType])
  const cap = agentCfg?.task_type_caps?.[taskType]
  if (cap != null) return clampTier(cap)
  return 3 // no floor → cheapest allowed
}

function readComplexityBucket(_taskId) {
  // Migration 074 will add tasks.complexity_bucket. Defensive read until then.
  try {
    const row = getDb().prepare('SELECT complexity_bucket FROM tasks WHERE id = ?').get(_taskId)
    return row?.complexity_bucket ?? null
  } catch {
    return null
  }
}

function readBriefSignals(project) {
  // Migration 076 will add projects.brief_signals_json (cached regex scan).
  // For now, regex-scan projects.tech_stack as an approximation.
  const text = project?.tech_stack || ''
  if (!text) return { brief_modifier: 0, brief_signal_label: null, brief_production: false }
  if (BRIEF_SIGNAL_PATTERNS.production.test(text)) return { brief_modifier: -1, brief_signal_label: 'production', brief_production: true }
  if (BRIEF_SIGNAL_PATTERNS.realtime.test(text)) return { brief_modifier: 0, brief_signal_label: 'realtime', brief_production: true }
  if (BRIEF_SIGNAL_PATTERNS.prototype.test(text)) return { brief_modifier: +1, brief_signal_label: 'prototype', brief_production: false }
  if (BRIEF_SIGNAL_PATTERNS.personal.test(text)) return { brief_modifier: +1, brief_signal_label: 'personal', brief_production: false }
  return { brief_modifier: 0, brief_signal_label: null, brief_production: false }
}

function probeBudgetGateSync(_projectId) {
  // budgetGate.check is async; the resolver runs sync today. For step 3c we
  // return an 'ok' default and let the async wiring in step 3e surface the real
  // verdict. Callers that need precision can override this via opts.
  return { pct_used: null, gate: 'ok' }
}

function probeCreditsState() {
  // Latest-per-provider from credits_snapshots. Uses a window function-free
  // query for SQLite compatibility.
  try {
    const rows = getDb().prepare(`
      SELECT provider, utilization_pct, fetch_ok
      FROM credits_snapshots AS cs
      WHERE captured_at = (
        SELECT MAX(captured_at) FROM credits_snapshots WHERE provider = cs.provider
      )
    `).all()
    const state = {}
    for (const r of rows) {
      state[r.provider] = r.fetch_ok ? Math.max(0, 100 - (r.utilization_pct ?? 0)) : 0
    }
    return state
  } catch { return {} }
}

// ─── Ladder resolution ─────────────────────────────────────────────────────

function pickFromLadder(role, startTier, creditsState) {
  const tiers = agentConfigService.getTiers(role)
  if (!tiers.length) return null
  const CREDITS_WARN_PCT = 5 // §03 §7.2 — below this, prefer fallback
  const sortedByTierAsc = [...tiers].sort((a, b) => a.tier - b.tier)
  const candidates = sortedByTierAsc.filter(t => t.tier >= startTier)

  for (const t of candidates) {
    const primaryProvider = inferProvider(t.engine, t.model)
    const primaryPct = creditsState[primaryProvider] ?? 100
    if (primaryPct >= CREDITS_WARN_PCT) {
      return { tier: t.tier, engine: t.engine, model: t.model, used_fallback: false }
    }
    if (t.fallback_engine) {
      const fbProvider = inferProvider(t.fallback_engine, t.fallback_model)
      const fbPct = creditsState[fbProvider] ?? 100
      if (fbPct >= CREDITS_WARN_PCT) {
        return { tier: t.tier, engine: t.fallback_engine, model: t.fallback_model, used_fallback: true }
      }
    }
  }
  return null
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

// ─── Pin handling ──────────────────────────────────────────────────────────

function resolvePin(task, ceoPinned) {
  if (task?.engine_override) {
    return { engine: task.engine_override, model: task.model_override ?? null, source: 'task_pin' }
  }
  if (ceoPinned?.engine) {
    return { engine: ceoPinned.engine, model: ceoPinned.model ?? null, source: 'ceo_pin' }
  }
  // L6 — stage-level pin via StageSettingsDialog's Engine tab. Only treated
  // as a pin when CEO explicitly set engine_override (nullable column; default
  // unset — unlike project.build_engine which defaults to 'openclaw' and
  // would be noise on every task). Paired model prefers model_engine_override
  // (set alongside the engine override), then falls back to model_override.
  if (task?.project_id && task?.stage) {
    const stageSetting = getStageSetting(task.project_id, task.stage)
    if (stageSetting.engine_override) {
      return {
        engine: stageSetting.engine_override,
        model: stageSetting.model_engine_override ?? stageSetting.model_override ?? null,
        source: 'stage_pin',
      }
    }
  }
  return null
}

/**
 * Look up (engine, model) in the role's ladder and return the matching tier.
 * Returns null when no rung matches — per §03 §10 this is "tier=unknown" and
 * the specialist veto takes over for the floor decision.
 */
function inferTierFromLadder(role, engine, model) {
  const tiers = agentConfigService.getTiers(role)
  for (const t of tiers) {
    if (t.engine === engine && (t.model ?? null) === (model ?? null)) return t.tier
    if (t.fallback_engine === engine && (t.fallback_model ?? null) === (model ?? null)) return t.tier
  }
  return null
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function clampTier(t) {
  if (t < 1) return 1
  if (t > 3) return 3
  return /** @type {Tier} */ (t)
}

function deriveConfidence(signals, pin) {
  if (pin) return 'high' // CEO explicitly chose
  if (signals.budget_state.gate === 'ok' && Object.keys(signals.credits_state).length > 0) return 'high'
  if (signals.attempt_count > 0) return 'medium'
  return 'medium'
}

function buildDraft({ signals, chosen, candidate, alternatives, rationale, signalsConsidered, veto, confidence, pinnedOverride }) {
  return {
    chosen: chosen || {
      tier: candidate,
      engine: null,
      model: null,
      expected_cost_usd: null,
    },
    effective_floor: signals.effective_floor,
    signals_considered: signalsConsidered,
    alternatives,
    budget_state: signals.budget_state,
    credits_state: signals.credits_state,
    veto,
    pinned_override: pinnedOverride,
    confidence,
    rationale,
  }
}
