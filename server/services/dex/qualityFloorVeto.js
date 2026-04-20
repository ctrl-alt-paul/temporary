/**
 * @module dex/qualityFloorVeto
 * Specialist-side veto check (§01 §3). Runs AFTER the tier resolver has picked
 * a tier; returns a veto info object when the pick is grounded-unsafe.
 *
 * Three signals defined in spec §01 §3.2:
 *   1. complexity_breach   — estimated_output_tokens > tier_max_output[tier]
 *      (stubbed — estimated_output_tokens not yet populated; will be filled
 *      by the spec agent in a later phase)
 *   2. pairing_forbidden   — role's task_type_caps_json forbids this tier
 *      for this task_type (e.g., Stride tier-3 integration is forbidden)
 *   3. prior_failure_telemetry — last 3 completed runs of (task_type, tier)
 *      across all projects → ≥2 failed/aborted
 *
 * Gated by `phase_e.quality_floor_veto.enabled` at the caller (runDecision).
 * A veto here does NOT dispatch the task — the caller short-circuits and
 * pauses.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §3
 */
import { getDb } from '../../db/sqlite.js'
import * as agentConfigService from '../agentConfigService.js'

/**
 * @typedef {Object} VetoInfo
 * @property {'complexity_breach'|'pairing_forbidden'|'prior_failure_telemetry'} triggered_signal
 * @property {1|2|3} proposed_tier
 * @property {1|2|3} floor                        the breached floor (min tier number allowed)
 * @property {string} details                     human-readable explanation
 * @property {null} resolution                    filled when CEO resolves via resolve-veto API
 * @property {null} resolved_by
 */

const PRIOR_FAILURE_WINDOW = 3
const PRIOR_FAILURE_THRESHOLD = 2

/**
 * Check a DecisionDraft against the three veto signals. Returns the first
 * match (signals ordered by severity: pairing > telemetry > complexity).
 *
 * @param {Object} task                            task row (id, task_type)
 * @param {Object} draft                           DecisionDraft from tier resolver
 * @param {string} role                            specialist key ('stride', 'knox', ...)
 * @returns {VetoInfo|null}
 */
export function checkVeto(task, draft, role) {
  if (!draft?.chosen) return null
  const tier = draft.chosen.tier
  if (tier == null) return null // resolver already vetoed (budget/credits); nothing to add here

  // Signal 2 — pairing forbidden (specialist's own cap says no)
  const pairing = checkPairingForbidden(role, task.task_type, tier)
  if (pairing) {
    return {
      triggered_signal: 'pairing_forbidden',
      proposed_tier: tier,
      floor: pairing.floor,
      details: `Role '${role}' task_type_caps forbids tier-${tier} for '${task.task_type}'. Minimum allowed: tier-${pairing.floor}.`,
      resolution: null,
      resolved_by: null,
    }
  }

  // Signal 3 — prior-failure telemetry
  const telemetry = checkPriorFailureTelemetry(task.task_type, tier)
  if (telemetry) {
    return {
      triggered_signal: 'prior_failure_telemetry',
      proposed_tier: tier,
      floor: draft.effective_floor ?? tier,
      details: `Last ${PRIOR_FAILURE_WINDOW} runs of (${task.task_type}, tier-${tier}) across projects: ${telemetry.failed}/${telemetry.total} failed or aborted.`,
      resolution: null,
      resolved_by: null,
    }
  }

  // Signal 1 — complexity breach (stub; requires estimated_output_tokens)
  return null
}

/**
 * §3.2.2 — specialist refuses certain (role, task_type, tier) triples.
 * Uses agent_config.task_type_caps_json as the data source. When the tier
 * chosen is CHEAPER than the role's cap (i.e., tier number > cap), the
 * pairing is forbidden.
 *
 * Reminder: lower tier number = more capable; cap is the minimum-capability
 * floor this role will work at for this task_type.
 */
function checkPairingForbidden(role, taskType, tier) {
  const cap = agentConfigService.getTaskTypeCap(role, taskType)
  if (cap == null) return null // no cap configured for this task_type
  if (tier > cap) {
    return { floor: cap }
  }
  return null
}

/**
 * §3.2.3 — look at the last PRIOR_FAILURE_WINDOW completed attempts for
 * this (task_type, tier) combination across all projects; veto if
 * PRIOR_FAILURE_THRESHOLD+ of them failed/aborted.
 *
 * Note: `task_run_attempts` does not yet carry task_type or chosen_tier as
 * columns; we join against tasks for task_type and read decision_json for
 * tier. For attempts without a decision_json (pre-Phase-E), we use the
 * model_used heuristic (cheap models → tier 3, premium → tier 1) — a
 * coarse fallback that still surfaces clear patterns.
 *
 * @returns {{failed:number,total:number}|null}  null if no veto
 */
function checkPriorFailureTelemetry(taskType, tier) {
  try {
    const rows = getDb().prepare(`
      SELECT tra.status, tra.decision_json, tra.model_used
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.task_type = ?
        AND tra.status IN ('completed', 'failed', 'aborted')
      ORDER BY tra.completed_at DESC
      LIMIT 50
    `).all(taskType)

    // Narrow to same-tier attempts (best effort — see JSDoc).
    const sameTier = rows.filter(r => inferAttemptTier(r) === tier).slice(0, PRIOR_FAILURE_WINDOW)
    if (sameTier.length < PRIOR_FAILURE_WINDOW) return null

    const failed = sameTier.filter(r => r.status === 'failed' || r.status === 'aborted').length
    if (failed >= PRIOR_FAILURE_THRESHOLD) {
      return { failed, total: sameTier.length }
    }
    return null
  } catch {
    return null
  }
}

function inferAttemptTier(row) {
  if (row.decision_json) {
    try {
      const d = JSON.parse(row.decision_json)
      if (d?.chosen?.tier != null) return d.chosen.tier
    } catch { /* fall through */ }
  }
  // Fallback heuristic for legacy attempts (pre-Phase-E): model → tier.
  const m = (row.model_used || '').toLowerCase()
  if (m.includes('opus') || m.includes('sonnet') || m.includes('gpt-5')) return 1
  if (m.includes('haiku') || m.includes('codex-5') || m.includes('gpt-5-mini')) return 2
  return 3
}
