/**
 * @module dex/vetoResolver
 * Handles the three CEO choices after a quality-floor veto fires (§01 §3.4):
 *
 *   1. approve_higher_tier — resume with a CEO-pinned higher tier
 *   2. wait_credits         — keep task paused; next dispatch picks fresh signals
 *   3. force_run            — resume at original tier, rationale required
 *
 * Each choice updates the task's stashed decision record with an `override`
 * block (§01 §5) and transitions the task back to `queued` so the runner can
 * pick it up. wait_credits leaves it paused_quality_floor → paused_credits so
 * a credits-reset monitor (Group 3) can resume it later.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §3.4, §5
 */
import { getDb } from '../../db/sqlite.js'
import * as taskService from '../taskService.js'
import { NotFoundError, ValidationError } from '../../utils/errors.js'

const FORCE_RUN_RATIONALE_MIN = 10

/**
 * @typedef {'approve_higher_tier'|'wait_credits'|'force_run'} VetoChoice
 *
 * @typedef {Object} ResolveResult
 * @property {string} task_id
 * @property {VetoChoice} choice
 * @property {string} new_status                      status the task is now in
 * @property {Object} override                        the override block appended to decision_json
 */

/**
 * Apply a CEO resolution to a vetoed task.
 *
 * @param {string} taskId
 * @param {VetoChoice} choice
 * @param {Object} [opts]
 * @param {string} [opts.rationale]                   required when choice='force_run'
 * @param {1|2|3} [opts.upgraded_tier]                optional hint for approve_higher_tier
 * @returns {ResolveResult}
 */
export function resolveVeto(taskId, choice, opts = {}) {
  if (!taskId) throw new ValidationError('task_id required')
  if (!['approve_higher_tier', 'wait_credits', 'force_run'].includes(choice)) {
    throw new ValidationError('choice must be approve_higher_tier | wait_credits | force_run')
  }

  const task = taskService.getTask(taskId)
  if (!task) throw new NotFoundError('Task', taskId)
  if (task.status !== 'paused_quality_floor' && task.status !== 'paused_credits') {
    throw new ValidationError(`Task status '${task.status}' — not paused on a veto`)
  }

  if (choice === 'force_run') {
    if (!opts.rationale || opts.rationale.length < FORCE_RUN_RATIONALE_MIN) {
      throw new ValidationError(`Rationale required (${FORCE_RUN_RATIONALE_MIN}+ chars) for force_run`)
    }
  }

  const override = buildOverride(choice, opts)
  appendOverrideToLatestAttempt(taskId, override)

  const newStatus = choice === 'wait_credits' ? 'paused_credits' : 'queued'
  if (newStatus !== task.status) {
    taskService.transitionTask(taskId, newStatus)
  }

  return { task_id: taskId, choice, new_status: newStatus, override }
}

function buildOverride(choice, opts) {
  const at = new Date().toISOString()
  if (choice === 'approve_higher_tier') {
    return {
      type: 'ceo_upgraded',
      at,
      rationale: opts.rationale ?? null,
      upgraded_tier: opts.upgraded_tier ?? null,
    }
  }
  if (choice === 'force_run') {
    return {
      type: 'ceo_forced',
      at,
      rationale: opts.rationale,
      quality_risk: true,
    }
  }
  return {
    type: 'ceo_waited',
    at,
    rationale: opts.rationale ?? null,
  }
}

/**
 * Merge an override block into the latest attempt's decision_json. If the
 * attempt row's decision is absent we still patch with a minimal stub so the
 * audit trail is preserved.
 */
function appendOverrideToLatestAttempt(taskId, override) {
  const db = getDb()
  const latest = db.prepare(
    'SELECT id, decision_json FROM task_run_attempts WHERE task_id = ? ORDER BY attempt DESC LIMIT 1'
  ).get(taskId)
  if (!latest) return
  let decision = {}
  try { decision = latest.decision_json ? JSON.parse(latest.decision_json) : {} } catch { decision = {} }
  decision.override = override
  db.prepare('UPDATE task_run_attempts SET decision_json = ? WHERE id = ?').run(JSON.stringify(decision), latest.id)
}
