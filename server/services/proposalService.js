/**
 * Proposal service — business logic for discovery proposals.
 */

import { randomUUID } from 'node:crypto'
import * as proposalRepo from '../repos/proposalRepo.js'
import * as scanRunRepo from '../repos/scanRunRepo.js'
import { createIdea, addCanvasItem } from './ideasService.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

// ─── List / Get ───────────────────────────────────────────────────────────────

export function listProposals(filters = {}) {
  return proposalRepo.listAll(filters)
}

export function getProposal(id) {
  const proposal = proposalRepo.findById(id)
  if (!proposal) throw new NotFoundError('Proposal', id)
  return proposal
}

// ─── Create / Update ──────────────────────────────────────────────────────────

export function createProposal(data) {
  if (!data.title?.trim()) throw new ValidationError('title is required')
  if (!data.type) throw new ValidationError('type is required')
  if (!data.source?.trim()) throw new ValidationError('source is required')
  if (!data.summary?.trim()) throw new ValidationError('summary is required')

  const id = randomUUID()
  const now = new Date().toISOString()
  const fields = {
    id,
    title: data.title.trim(),
    type: data.type,
    source: data.source.trim(),
    summary: data.summary.trim(),
    status: data.status || 'pending',
    signal_strength: data.signal_strength || 'moderate',
    evidence_json: data.evidence_json ? JSON.stringify(data.evidence_json) : null,
    analysis_json: data.analysis_json ? JSON.stringify(data.analysis_json) : null,
    target_project_id: data.target_project_id || null,
    recommendation: data.recommendation || null,
    recommendation_rationale: data.recommendation_rationale || null,
    estimated_effort: data.estimated_effort || null,
    scan_run_id: data.scan_run_id || null,
    created_at: now,
  }
  proposalRepo.create(fields)
  return proposalRepo.findById(id)
}

const ALLOWED_UPDATE_FIELDS = [
  'title', 'type', 'source', 'summary', 'signal_strength',
  'evidence_json', 'analysis_json', 'target_project_id',
  'recommendation', 'recommendation_rationale', 'estimated_effort',
  'ceo_notes',
]

export function updateProposal(id, updates) {
  getProposal(id) // throws if missing
  const filtered = {}
  for (const key of ALLOWED_UPDATE_FIELDS) {
    if (updates[key] !== undefined) {
      filtered[key] = updates[key]
    }
  }
  if (Object.keys(filtered).length === 0) return proposalRepo.findById(id)
  proposalRepo.updateFields(id, filtered)
  return proposalRepo.findById(id)
}

// ─── Approve / Reject / Shelve ────────────────────────────────────────────────

/**
 * Approve a proposal to Ideas Lab — creates an idea with canvas pre-populated.
 * Canvas seeding per spec:
 *   description ← summary
 *   problem     ← summary + evidence highlights
 *   users       ← analysis_json.target_users
 *   features    ← analysis_json.suggested_features
 *   risks       ← analysis_json.risks
 *   questions   ← auto-generated from gaps
 *   constraints ← estimated_effort note
 */
export function approveToIdeasLab(id, ceoNotes = null) {
  const proposal = getProposal(id)
  const now = new Date().toISOString()

  // Create idea from proposal
  const idea = createIdea(proposal.title)

  // Seed description from summary
  if (proposal.summary) {
    addCanvasItem(idea.id, { section: 'description', content: proposal.summary })
  }

  // Seed problem from summary + evidence highlights
  if (proposal.summary) {
    addCanvasItem(idea.id, { section: 'problem', content: proposal.summary })
  }

  // Parse evidence — add top evidence items as problem context (max 5)
  if (proposal.evidence_json) {
    try {
      const evidence = JSON.parse(proposal.evidence_json)
      if (Array.isArray(evidence)) {
        const topItems = evidence.slice(0, 5)
        for (const item of topItems) {
          const title = item.title || item.text || item.description
          const source = item.source || ''
          const url = item.url || ''
          const content = [title, source, url].filter(Boolean).join(' — ')
          if (content) addCanvasItem(idea.id, { section: 'problem', content })
        }
      }
    } catch { /* skip malformed evidence */ }
  }

  // Parse analysis_json and seed canvas sections
  if (proposal.analysis_json) {
    try {
      const analysis = JSON.parse(proposal.analysis_json)

      // Target users
      if (analysis.target_users) {
        addCanvasItem(idea.id, { section: 'users', content: analysis.target_users })
      }

      // Suggested features
      if (Array.isArray(analysis.suggested_features)) {
        for (const feat of analysis.suggested_features) {
          addCanvasItem(idea.id, { section: 'features', content: feat })
        }
      }

      // Existing solutions / competitive landscape
      if (analysis.existing_solutions) {
        const solutions = Array.isArray(analysis.existing_solutions)
          ? `Existing solutions: ${analysis.existing_solutions.join(', ')}`
          : `Existing solutions: ${analysis.existing_solutions}`
        addCanvasItem(idea.id, { section: 'constraints', content: solutions })
      }

      // Gap
      if (analysis.gap) {
        addCanvasItem(idea.id, { section: 'problem', content: `Gap: ${analysis.gap}` })
      }

      // Monetisation angle
      if (analysis.monetisation_angle) {
        addCanvasItem(idea.id, { section: 'features', content: `Monetisation: ${analysis.monetisation_angle}` })
      }

      // Risks
      if (Array.isArray(analysis.risks)) {
        for (const risk of analysis.risks) {
          addCanvasItem(idea.id, { section: 'risks', content: risk })
        }
      }
    } catch { /* skip malformed analysis */ }
  }

  // Auto-generate questions
  const questions = [
    'Validate market size and willingness to pay',
    'Identify primary distribution channels',
  ]
  if (!proposal.analysis_json) {
    questions.push('Research competitive landscape')
  }
  for (const q of questions) {
    addCanvasItem(idea.id, { section: 'questions', content: q })
  }

  // Effort constraint
  if (proposal.estimated_effort) {
    addCanvasItem(idea.id, {
      section: 'constraints',
      content: `Estimated effort: ${proposal.estimated_effort}`,
    })
  }

  // Update proposal status
  const updateFields = {
    status: 'approved',
    target_idea_id: idea.id,
    reviewed_at: now,
  }
  if (ceoNotes) updateFields.ceo_notes = ceoNotes
  proposalRepo.updateFields(id, updateFields)

  return proposalRepo.findById(id)
}

export function approveToProjectChat(id, ceoNotes = null) {
  const proposal = getProposal(id)
  if (!['feature', 'improvement'].includes(proposal.type)) {
    throw new ValidationError('Only feature/improvement proposals can be routed to Project Chat')
  }
  const now = new Date().toISOString()
  const updateFields = { status: 'approved', reviewed_at: now }
  if (ceoNotes) updateFields.ceo_notes = ceoNotes
  proposalRepo.updateFields(id, updateFields)
  return proposalRepo.findById(id)
}

export function rejectProposal(id, reason = null) {
  getProposal(id)
  const now = new Date().toISOString()
  const updateFields = { status: 'rejected', reviewed_at: now }
  if (reason) updateFields.ceo_notes = reason
  proposalRepo.updateFields(id, updateFields)
  return proposalRepo.findById(id)
}

export function shelveProposal(id) {
  getProposal(id)
  const now = new Date().toISOString()
  proposalRepo.updateFields(id, { status: 'shelved', reviewed_at: now })
  return proposalRepo.findById(id)
}

// ─── Merge ────────────────────────────────────────────────────────────────────

export function mergeProposals(targetId, sourceId) {
  const target = getProposal(targetId)
  const source = getProposal(sourceId)

  // Merge evidence arrays
  let targetEvidence = []
  let sourceEvidence = []
  try { if (target.evidence_json) targetEvidence = JSON.parse(target.evidence_json) } catch { /* skip */ }
  try { if (source.evidence_json) sourceEvidence = JSON.parse(source.evidence_json) } catch { /* skip */ }
  const mergedEvidence = [...targetEvidence, ...sourceEvidence]

  // Upgrade signal strength if combining strong evidence
  let newStrength = target.signal_strength
  if (source.signal_strength === 'strong' || mergedEvidence.length >= 8) {
    newStrength = 'strong'
  } else if (mergedEvidence.length >= 4 && newStrength === 'weak') {
    newStrength = 'moderate'
  }

  // Update merged_from_ids
  const existingMerged = target.merged_from_ids ? target.merged_from_ids.split(',') : []
  existingMerged.push(sourceId)

  proposalRepo.updateFields(targetId, {
    evidence_json: JSON.stringify(mergedEvidence),
    merged_from_ids: existingMerged.join(','),
    signal_strength: newStrength,
  })

  // Mark source as merged
  proposalRepo.updateFields(sourceId, {
    status: 'merged',
    merged_into_id: targetId,
  })

  return proposalRepo.findById(targetId)
}

// ─── Stats ────────────────────────────────────────────────────────────────────

export function getProposalStats() {
  return proposalRepo.countByStatus()
}

export function getRecentScanActivity() {
  const runs = scanRunRepo.listAll({})
  return runs.length > 0 ? runs[0] : null
}
