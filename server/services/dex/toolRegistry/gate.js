/**
 * @module dex/toolRegistry/gate
 * Gate (stage advancement) tools. Spec 04 §2.4.
 */
import * as gateService from '../../gateService.js'
import { getDb } from '../../../db/sqlite.js'

const REQ_PROJECT = (i) => ({
  ok: !!i?.project_id,
  errors: !i?.project_id ? ['project_id required'] : [],
})

/**
 * Block approve_gate on stages configured `force_manual` — that setting is
 * the CEO's hard "I must review this gate" override, and even a
 * danger-zone allowlist cannot bypass it. Looks up the stage the project
 * is currently in (which is the `fromStage` of the advance).
 */
function validateGateApprovalAllowed(input) {
  const req = REQ_PROJECT(input)
  if (!req.ok) return req
  try {
    const db = getDb()
    const proj = db.prepare('SELECT stage FROM projects WHERE id = ?').get(input.project_id)
    const stage = proj?.stage
    if (!stage) return { ok: true, errors: [] }
    const setting = db.prepare(
      'SELECT approval_mode FROM project_stage_settings WHERE project_id = ? AND stage = ?',
    ).get(input.project_id, stage)
    if (setting?.approval_mode === 'force_manual') {
      return {
        ok: false,
        errors: [`stage "${stage}" is set to force_manual — only a CEO can approve this gate`],
      }
    }
  } catch { /* non-fatal — fall through */ }
  return { ok: true, errors: [] }
}

export const GATE_TOOLS = [
  {
    name: 'request_gate_advance',
    capability_group: 'gate',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Flag a project for gate advance review (safe — no state change on entity)',
    validateInput: REQ_PROJECT,
    captureBefore: () => null,
    dispatch: async (input) => gateService.requestAdvancement(input.project_id, input.options || {}),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'request_is_informational' }),
  },
  {
    name: 'validate_gate_ready',
    capability_group: 'gate',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Check whether a project is ready to advance to the next stage (dry-run; no mutation)',
    validateInput: REQ_PROJECT,
    captureBefore: () => null,
    dispatch: async (input) => gateService.validateAdvancement(input.project_id),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'validate_is_read_only' }),
  },
  {
    name: 'approve_gate',
    capability_group: 'gate',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'danger',
    description: 'Advance a project past a gate into the next stage (Danger Zone — stage progression is one-way)',
    validateInput: validateGateApprovalAllowed,
    captureBefore: (input) => {
      try { return gateService.validateAdvancement(input.project_id) } catch { return null }
    },
    dispatch: async (input) => gateService.approveAdvancement(input.project_id, input.notes || ''),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'gate_advance_is_one_way_use_send_back_stage' }),
  },
  {
    name: 'reject_gate',
    capability_group: 'gate',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Reject a pending gate advance request',
    validateInput: REQ_PROJECT,
    captureBefore: () => null,
    dispatch: async (input) => gateService.rejectAdvancement(input.project_id, input.reason || ''),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'rejection_is_informational' }),
  },
  {
    name: 'send_back_stage',
    capability_group: 'gate',
    danger_zone: true,
    // NOT allowlistable per spec 04 §5 — always requires CEO approval
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'danger',
    description: 'Send a project back to a previous stage (HARD ESCALATION — deletes downstream tasks)',
    validateInput: REQ_PROJECT,
    captureBefore: (input) => {
      try { return gateService.getGateHistory(input.project_id) } catch { return null }
    },
    dispatch: async (input) => gateService.sendBack(input.project_id, input.reason || ''),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'send_back_destroys_downstream_tasks' }),
  },
]
