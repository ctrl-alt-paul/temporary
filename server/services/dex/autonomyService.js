/**
 * @module dex/autonomyService
 * Phase E §08 §5 — per-project autonomy resolution.
 *
 * `projects.autonomy_json` replaces the single-value `dex_autonomy_mode` with
 * a richer shape:
 *
 *   {
 *     overall: 'supervised',
 *     per_stage: { build: 'supervised', test: 'autonomous', ... },
 *     per_role:  { rift: 'autonomous', stride: 'supervised', ... },
 *     per_action:{ approve_deliverable: 'inherit', approve_gate: 'escalate', ... }
 *   }
 *
 * Resolution order (most-specific wins; 'inherit' falls through):
 *   per_action[action] > per_stage[task.stage] > per_role[role] > overall > legacy column
 *
 * 'manual' at any level short-circuits to "CEO must approve".
 * Backcompat: when autonomy_json is null, falls back to legacy
 * dex_autonomy_mode so existing projects continue to work.
 *
 * §08 §5.3 — authority_rules always wins. Autonomy grants the power;
 * authority decides whether that power can be used. Callers consult
 * authorityService FIRST, then this service.
 */
import { getDb } from '../../db/sqlite.js'
import { isEnabled as isFlagEnabled, FLAGS } from './phaseEFlags.js'

/** @typedef {'manual'|'supervised'|'autonomous'|'continuous'} AutonomyMode */

const VALID_MODES = new Set(['manual', 'supervised', 'autonomous', 'continuous'])

/**
 * @typedef {Object} AutonomyResolveResult
 * @property {AutonomyMode} mode                       effective mode for this action
 * @property {'action'|'stage'|'role'|'overall'|'legacy'|'default'} matched_via
 * @property {boolean} auto_allowed                    convenience: mode ∈ {autonomous, continuous}
 */

/**
 * Resolve the effective autonomy mode for a given project + action context.
 *
 * @param {Object} args
 * @param {string} args.projectId
 * @param {string} [args.action]                       'approve_deliverable' | 'schedule_job' | ...
 * @param {string} [args.stage]                        task stage if applicable
 * @param {string} [args.role]                         specialist key ('stride', 'rift', ...)
 * @returns {AutonomyResolveResult}
 */
export function resolveAutonomy({ projectId, action, stage, role }) {
  const row = readProjectAutonomy(projectId)

  // Feature-flag gate: fall back to legacy mode until autonomy_json is the source of truth.
  if (!isFlagEnabled(FLAGS.AUTONOMY_JSON_ENABLED) || !row.autonomy) {
    const legacy = normaliseMode(row.legacy) || 'manual'
    return { mode: legacy, matched_via: 'legacy', auto_allowed: autoAllowed(legacy) }
  }

  const autonomy = row.autonomy
  const levels = [
    ['action', autonomy.per_action?.[action]],
    ['stage', autonomy.per_stage?.[stage]],
    ['role', autonomy.per_role?.[role]],
    ['overall', autonomy.overall],
  ]

  for (const [label, value] of levels) {
    const mode = normaliseMode(value)
    if (!mode || mode === 'inherit') continue
    return { mode, matched_via: label, auto_allowed: autoAllowed(mode) }
  }

  // Nothing matched — fall back to legacy column, then hard default.
  const legacy = normaliseMode(row.legacy) || 'manual'
  return { mode: legacy, matched_via: 'default', auto_allowed: autoAllowed(legacy) }
}

/**
 * Convenience: returns true when Dex may auto-execute an action for this
 * context. False for manual/supervised modes — caller should queue a CEO
 * approval instead.
 */
export function autonomyAllowsAction(action, { projectId, stage, role }) {
  if (!projectId) return false
  return resolveAutonomy({ projectId, action, stage, role }).auto_allowed
}

// ─── Internal ──────────────────────────────────────────────────────────────

function readProjectAutonomy(projectId) {
  try {
    const row = getDb().prepare(
      'SELECT autonomy_json, dex_autonomy_mode FROM projects WHERE id = ?'
    ).get(projectId)
    if (!row) return { autonomy: null, legacy: 'manual' }
    let autonomy = null
    if (row.autonomy_json) {
      try { autonomy = JSON.parse(row.autonomy_json) } catch { autonomy = null }
    }
    return { autonomy, legacy: row.dex_autonomy_mode || 'manual' }
  } catch {
    return { autonomy: null, legacy: 'manual' }
  }
}

function normaliseMode(value) {
  if (value === 'inherit') return 'inherit'
  if (VALID_MODES.has(value)) return value
  return null
}

function autoAllowed(mode) {
  return mode === 'autonomous' || mode === 'continuous'
}
