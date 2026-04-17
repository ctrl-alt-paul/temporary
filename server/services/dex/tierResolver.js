/**
 * @module dex/tierResolver
 * Legacy narrow resolver (resolveTier) used by subAgentInvocation. Phase E's
 * multi-signal resolver lives in tierResolverPhaseE.js and is re-exported
 * here as `resolve` so the spec §03 §12 API (tierResolver.js exports resolve)
 * is satisfied without replacing the existing caller.
 *
 * Resolves the effective engine/model for a sub-agent task given:
 *   - agent_config ladder (from agentConfigService)
 *   - per-task-type max-tier cap
 *   - project stage setting override (existing project_stage_settings table)
 *   - task-level pin (tasks.engine_override / model_override)
 *   - budget throttle downgrade (ctx._throttle from toolbelt)
 *
 * Precedence (most specific wins):
 *   task pin → project stage setting → agent ladder start tier
 *
 * Spec: docs/dex/01-agents-and-tiers.md §4–5, docs/dex/08d-sub-agent-invocation.md §2.1
 */
import * as agentConfigService from '../agentConfigService.js'
import { getDb } from '../../db/sqlite.js'

/**
 * @typedef {Object} ResolvedTier
 * @property {number|null} tier      null when overridden directly (task pin / stage setting)
 * @property {string} engine
 * @property {string|null} model
 * @property {string} source         'task_pin' | 'stage_setting' | 'ladder' | 'ladder_throttled'
 */

/**
 * @param {Object} args
 * @param {string} args.agentKey
 * @param {string} args.taskType      e.g. 'feature' | 'spec' | 'scaffolding'
 * @param {string} [args.stage]       'build' | 'design' | etc — for stage-setting lookup
 * @param {string} [args.projectId]
 * @param {string} [args.taskId]      if present, check task pin first
 * @param {boolean} [args.throttle]   budget-driven one-tier downgrade
 * @param {string}  [args.taskPriority] 'low'|'medium'|'high'|'critical' — when set, prevents auto-downgrade below T2 for critical/high tasks
 * @returns {ResolvedTier|null} — includes `needs_escalation: true` when throttle requested but quality would suffer
 */
export function resolveTier(args) {
  const { agentKey, taskType, stage, projectId, taskId, throttle, taskPriority } = args

  // 1. Task pin — highest priority
  if (taskId) {
    const pin = taskPin(taskId)
    if (pin?.engine_override) {
      return { tier: null, engine: pin.engine_override, model: pin.model_override || null, source: 'task_pin' }
    }
  }

  // 2. Project stage setting
  if (projectId && stage) {
    const ss = stageSetting(projectId, stage)
    if (ss?.engine) {
      return { tier: null, engine: ss.engine, model: ss.model || null, source: 'stage_setting' }
    }
  }

  // 3. Agent ladder — pick start tier respecting per-task-type cap
  const tiers = agentConfigService.getTiers(agentKey)
  if (tiers.length === 0) return null
  const cap = agentConfigService.getTaskTypeCap(agentKey, taskType)

  let chosenTier = tiers[0].tier
  if (cap !== null && chosenTier < cap) {
    // Start tier can't exceed the cap (lower tier = higher priority in spec 01 language)
    // But a cap *limits* how high we can go — if our T1 is at tier 1 and cap is 2,
    // we're still allowed to use T1. The cap excludes lower tiers (higher numbers);
    // we can't escape above the cap.
    // For our default start = tier 1, cap = 2 means tiers 1 and 2 allowed.
    // So chosenTier stays at 1. Nothing to adjust here.
  }

  // 4. Throttle downgrade — one tier down (up in tier number) within cap
  if (throttle) {
    const nextTierNum = chosenTier + 1
    const nextTier = tiers.find(t => t.tier === nextTierNum)
    const canDowngrade = nextTier && (cap === null || nextTierNum <= cap)

    if (canDowngrade) {
      // Priority-aware escalation: critical/high tasks shouldn't silently
      // downgrade below T2 (the "fast but capable" tier). Dropping to T3
      // (Cursor/Minimax) risks output quality on hard work. Instead of
      // auto-downgrading, flag needs_escalation so the caller can queue an
      // approval — CEO decides whether to accept the quality risk.
      const isHighPriority = ['critical', 'high'].includes(taskPriority)
      if (isHighPriority && nextTierNum > 2) {
        const start = tiers.find(t => t.tier === chosenTier) || tiers[0]
        return {
          tier: start.tier, engine: start.engine, model: start.model,
          source: 'ladder_throttle_blocked_by_priority',
          needs_escalation: true,
          reason: `task priority '${taskPriority}' prevents auto-downgrade to tier ${nextTierNum} (${nextTier.engine}/${nextTier.model}) — CEO approval needed`,
        }
      }
      return { tier: nextTier.tier, engine: nextTier.engine, model: nextTier.model, source: 'ladder_throttled' }
    }

    // Cap prevents downgrade entirely. If under throttle + can't shift →
    // escalate if the task matters. Low-priority tasks just run at current.
    const isHighPriority = ['critical', 'high'].includes(taskPriority)
    if (isHighPriority) {
      const start = tiers.find(t => t.tier === chosenTier) || tiers[0]
      return {
        tier: start.tier, engine: start.engine, model: start.model,
        source: 'ladder_throttle_blocked_by_cap',
        needs_escalation: true,
        reason: `budget pressure but cap=${cap} prevents downgrade from tier ${chosenTier} — CEO should decide whether to proceed at full cost`,
      }
    }
    // Low-priority, cap blocks downgrade: just run at current tier, budget allows it
  }

  const start = tiers.find(t => t.tier === chosenTier) || tiers[0]
  return { tier: start.tier, engine: start.engine, model: start.model, source: 'ladder' }
}

// ─── Internal lookups ──────────────────────────────────────────────────────

function taskPin(taskId) {
  try {
    return getDb().prepare('SELECT engine_override, model_override FROM tasks WHERE id = ?').get(taskId)
  } catch { return null }
}

function stageSetting(projectId, stage) {
  try {
    const row = getDb().prepare(
      'SELECT engine, model FROM project_stage_settings WHERE project_id = ? AND stage = ?'
    ).get(projectId, stage)
    return row
  } catch {
    // Table may not exist in older schemas; graceful fallback to ladder
    return null
  }
}

// Phase E §03 §12 — re-export the multi-signal resolver at this path.
export { resolve } from './tierResolverPhaseE.js'
