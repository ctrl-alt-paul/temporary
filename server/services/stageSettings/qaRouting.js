// QA bug-routing resolver — authority-first.
//
// Decision precedence:
//   1. Stage `qa_bug_routing='auto'` — auto-route (Dex materialises fix +
//      re-test tasks and proceeds; no CEO pause).
//   2. Stage `qa_bug_routing='pause'` (default) — consult authority. If CEO
//      has granted `auto_run_qa_fixes` (project-scoped or global, role=dex),
//      return auto.
//   3. Otherwise — return pause.
//
// Day-one: no seed row exists for `auto_run_qa_fixes`. authorityService.resolve
// returns fail-closed `escalate`, so the resolver falls through to stage default.
// Matches pre-L5a behaviour. Net-new code path is dormant until a CEO seeds
// a project-scoped rule via the Phase-2 ProjectSettingsPanel.

import { resolve as resolveAuthority } from '../dex/authorityService.js'
import { getStageSetting } from './read.js'
import { AUTHORITY_ACTIONS } from './constants.js'

/**
 * @param {Object} args
 * @param {string} args.projectId
 * @param {string} args.stage
 * @returns {{decision: 'auto'|'pause', reason: string}}
 */
export function resolveQaRouting({ projectId, stage }) {
  const setting = getStageSetting(projectId, stage)

  if (setting.qa_bug_routing === 'auto') {
    return { decision: 'auto', reason: 'stage_auto' }
  }

  try {
    const auth = resolveAuthority({
      action: AUTHORITY_ACTIONS.AUTO_RUN_QA_FIXES,
      projectId,
      role: 'dex',
    })
    if (auth?.resolution === 'auto') {
      return {
        decision: 'auto',
        reason: `authority_grant:${AUTHORITY_ACTIONS.AUTO_RUN_QA_FIXES}`,
      }
    }
  } catch {
    // Fail closed.
  }
  return { decision: 'pause', reason: 'stage_pause' }
}
