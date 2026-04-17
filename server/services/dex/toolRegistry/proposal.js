/**
 * @module dex/toolRegistry/proposal
 * Proposal tools (discovery/improvement scans → CEO decisions). Spec 04 §2.5
 * + Phase E §10 (validate, merge-many, split, attach_evidence).
 */
import * as proposalService from '../../proposalService.js'
import * as marketValidationService from '../../marketValidationService.js'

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

  // Phase E §10 §4.1 — Validate a proposal via marketValidationService.
  {
    name: 'validate_proposal',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Run validation on a proposal (marketValidationService). depth ∈ shallow|standard|deep; model override optional; runs async and writes validation_id back on completion.',
    validateInput: (input) => {
      const errors = []
      if (!input?.id) errors.push('id required')
      const validDepths = ['shallow', 'standard', 'deep']
      if (input?.depth && !validDepths.includes(input.depth)) errors.push(`depth must be one of ${validDepths.join('|')}`)
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => proposalService.getProposal(input.id),
    dispatch: async (input) => marketValidationService.runValidation(
      'proposal',
      input.id,
      input.depth || 'standard',
      input.model || null,
    ),
    captureAfter: (output) => ({
      report_id: output?.reportId || output?.id || null,
      entry_type: 'proposal',
    }),
    compensating_action: () => ({ type: 'none', reason: 'validation_writes_separate_report' }),
  },

  // Phase E §10 §4.2 — Merge N proposals into a primary.
  {
    name: 'merge_proposals',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Merge proposals: primary_id absorbs evidence/signal from each merge_id; merged rows flip to status=merged. Writes rationale to primary.ceo_notes.',
    validateInput: (input) => {
      const errors = []
      if (!input?.primary_id) errors.push('primary_id required')
      if (!Array.isArray(input?.merge_ids) || input.merge_ids.length === 0) {
        errors.push('merge_ids (non-empty array) required')
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => ({
      primary: proposalService.getProposal(input.primary_id),
      merged: (input.merge_ids || []).map((id) => {
        try { return proposalService.getProposal(id) } catch { return null }
      }).filter(Boolean),
    }),
    dispatch: async (input) => proposalService.mergeProposalsMany(input.primary_id, input.merge_ids, input.rationale || null),
    captureAfter: (output) => snap(output),
    compensating_action: () => ({ type: 'none', reason: 'merge_changes_multiple_rows_revert_needs_manual_repoint' }),
  },

  // Phase E §10 §4.3 — Split source into N derivatives.
  {
    name: 'split_proposal',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Split a source proposal into N new derivatives. Source flips to status=split; each derivative has merged_from_ids=[source_id].',
    validateInput: (input) => {
      const errors = []
      if (!input?.source_id) errors.push('source_id required')
      if (!Array.isArray(input?.derivatives) || input.derivatives.length === 0) {
        errors.push('derivatives (non-empty array) required')
      } else {
        for (let i = 0; i < input.derivatives.length; i += 1) {
          const d = input.derivatives[i]
          if (!d?.title) errors.push(`derivatives[${i}].title required`)
          if (!d?.summary) errors.push(`derivatives[${i}].summary required`)
          if (!d?.type) errors.push(`derivatives[${i}].type required`)
        }
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => proposalService.getProposal(input.source_id),
    dispatch: async (input) => proposalService.splitProposal(input.source_id, input.derivatives, input.rationale || null),
    captureAfter: (output) => ({
      source: snap(output?.source),
      derivatives: (output?.derivatives || []).map(snap),
    }),
    compensating_action: () => ({ type: 'none', reason: 'split_revert_needs_manual_cleanup' }),
  },

  // Phase E §10 §4.4 — Append an evidence item to a proposal.
  {
    name: 'attach_evidence',
    capability_group: 'proposal',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Append an evidence item to a proposal. kind ∈ url|file|note|audit_ref.',
    validateInput: (input) => {
      const errors = []
      if (!input?.proposal_id) errors.push('proposal_id required')
      if (!input?.evidence) errors.push('evidence required')
      else {
        if (!input.evidence.kind) errors.push('evidence.kind required')
        if (!input.evidence.value) errors.push('evidence.value required')
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => proposalService.getProposal(input.proposal_id),
    dispatch: async (input) => proposalService.attachEvidence(input.proposal_id, input.evidence),
    captureAfter: (output) => snap(output),
    compensating_action: () => ({ type: 'none', reason: 'evidence_append_only' }),
  },
]
