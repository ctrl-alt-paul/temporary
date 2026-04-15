/**
 * @module dex/toolRegistry/proposal
 * Proposal tools (discovery/improvement scans → CEO decisions). Spec 04 §2.5.
 */
import * as proposalService from '../../proposalService.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

const snap = (p) => p ? { id: p.id, title: p.title, status: p.status, type: p.type, signal_strength: p.signal_strength } : null

export const PROPOSAL_TOOLS = [
  {
    name: 'create_proposal',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'File a new proposal (discovery, feature, improvement, market_gap)',
    validateInput: (input) => {
      const errors = []
      if (!input?.title) errors.push('title required')
      if (!input?.summary) errors.push('summary required')
      if (!input?.type) errors.push('type required (new_product|market_gap|feature|improvement)')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input) => proposalService.createProposal(input),
    captureAfter: (output) => snap(output),
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'shelve_proposal', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'update_proposal',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Patch a proposal (edit title, summary, analysis, etc.)',
    validateInput: REQ_ID,
    captureBefore: (input) => proposalService.getProposal(input.id),
    dispatch: async (input) => { const { id, ...patch } = input; return proposalService.updateProposal(id, patch) },
    captureAfter: (output) => snap(output),
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'update_proposal', input: { id: input.id, ...before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'approve_proposal',
    capability_group: 'proposal',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'warn',
    description: 'Approve a proposal — sends it to Ideas Lab OR directly to Project Chat depending on type (Danger Zone)',
    validateInput: REQ_ID,
    captureBefore: (input) => proposalService.getProposal(input.id),
    dispatch: async (input) => {
      const destination = input.destination || 'ideas'   // 'ideas' | 'project_chat'
      return destination === 'project_chat'
        ? proposalService.approveToProjectChat(input.id, input.notes || null)
        : proposalService.approveToIdeasLab(input.id, input.notes || null)
    },
    captureAfter: (output) => snap(output),
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'update_proposal', input: { id: input.id, status: 'pending' } }),
  },
  {
    name: 'reject_proposal',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Reject a proposal with reason',
    validateInput: REQ_ID,
    captureBefore: (input) => proposalService.getProposal(input.id),
    dispatch: async (input) => proposalService.rejectProposal(input.id, input.reason || null),
    captureAfter: (output) => snap(output),
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'update_proposal', input: { id: input.id, status: 'pending' } }),
  },
  {
    name: 'shelve_proposal',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Shelve a proposal for later review',
    validateInput: REQ_ID,
    captureBefore: (input) => proposalService.getProposal(input.id),
    dispatch: async (input) => proposalService.shelveProposal(input.id),
    captureAfter: (output) => snap(output),
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'update_proposal', input: { id: input.id, status: 'pending' } }),
  },
]
