/**
 * @module dex/toolRegistry/deliverable
 * Deliverable review tool. Spec 04 §2.4.
 */
import * as orchestrator from '../../orchestratorService.js'

export const DELIVERABLE_TOOLS = [
  {
    name: 'review_deliverable',
    capability_group: 'deliverable',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Review a deliverable (approve | reject | changes_requested) — may trigger gate advance when approved',
    validateInput: (input) => {
      const errors = []
      if (!input?.id) errors.push('id required')
      if (!['approved', 'rejected', 'revision_requested'].includes(input?.decision)) errors.push('decision must be approved|rejected|revision_requested')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => orchestrator.getDeliverable(input.id),
    dispatch: async (input) => orchestrator.reviewDeliverable(input.id, input.decision, input.notes || ''),
    captureAfter: (output) => output,
    // A reviewed deliverable's status change can be reverted by re-reviewing
    // with the previous decision — but that has its own side effects (gate
    // advance, etc.), so the most conservative "undo" is a no-op note.
    compensating_action: () => ({ type: 'none', reason: 'review_side_effects_not_safe_to_auto_undo' }),
  },
]
