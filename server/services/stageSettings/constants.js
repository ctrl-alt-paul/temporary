// Constants shared across stageSettings sub-modules. Kept in one place so
// tests and callers reference the same strings (grep stays useful).

// Per spec 08 §6.2 — approval_mode enum:
//   'auto'          → auto-approve when autonomy allows.
//   'manual'        → queue CEO; authority grants can override (authority-first).
//   'force_manual'  → HARD lock. Authority CANNOT override (CEO escape hatch, L5a #015).
export const VALID_APPROVAL_MODES = ['manual', 'auto', 'force_manual']

// Stages with per-stage settings.
export const SETTABLE_STAGES = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']

// Valid values for qa_bug_routing per stage setting.
export const VALID_QA_BUG_ROUTING = ['pause', 'auto']

// Valid values for wireframe_mode (design stage only).
export const VALID_WIREFRAME_MODES = ['off', 'manual', 'auto']

/**
 * Authority action names consulted by the resolvers. Authority rules live in
 * the authority_rules table and are queried via dex/authorityService.resolve().
 *
 * Freezing the object so a typo in a caller crashes loudly rather than
 * silently reading `undefined`.
 */
export const AUTHORITY_ACTIONS = Object.freeze({
  APPROVE_DELIVERABLE_WHEN_STAGE_MANUAL: 'approve_deliverable_when_stage_manual',
  APPROVE_GATE: 'approve_gate',
  AUTO_RUN_QA_FIXES: 'auto_run_qa_fixes',
})
