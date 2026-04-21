// Approval resolver — authority-first with force_manual strict short-circuit.
//
// Decision precedence (most-specific wins):
//   1. Stage `force_manual` — HARD LOCK. CEO escape hatch; no authority
//      can override. Returns manual immediately. (#015)
//   2. Stage `auto` — return auto without consulting authority.
//   3. Stage `manual` — consult authority_rules. If CEO has granted the
//      action (project-scoped or global, role='dex'), return auto.
//   4. Otherwise (authority escalate/block/log_only/missing) — return manual.
//
// Fail closed: if authority resolution throws, queue CEO.

import { resolve as resolveAuthority } from '../dex/authorityService.js'
import { getStageSetting } from './read.js'
import { AUTHORITY_ACTIONS } from './constants.js'

/**
 * @param {Object} args
 * @param {string} args.projectId
 * @param {string} args.stage
 * @param {string} [args.action]  authority action to consult when stage=manual
 * @returns {{decision: 'auto'|'manual', reason: string}}
 */
export function resolveApproval({
  projectId,
  stage,
  action = AUTHORITY_ACTIONS.APPROVE_DELIVERABLE_WHEN_STAGE_MANUAL,
}) {
  const setting = getStageSetting(projectId, stage)

  // #015 — hard lock. force_manual beats authority.
  if (setting.approval_mode === 'force_manual') {
    return { decision: 'manual', reason: 'force_manual_locked' }
  }

  if (setting.approval_mode === 'auto') {
    return { decision: 'auto', reason: 'stage_auto' }
  }

  // Stage manual — consult authority.
  try {
    const auth = resolveAuthority({ action, projectId, role: 'dex' })
    if (auth?.resolution === 'auto') {
      return { decision: 'auto', reason: `authority_grant:${action}` }
    }
  } catch {
    // Fail closed.
  }
  return { decision: 'manual', reason: 'stage_manual' }
}
