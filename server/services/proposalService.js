/**
 * Proposal service — business logic for discovery proposals.
 */

import { randomUUID } from 'node:crypto'
import * as proposalRepo from '../repos/proposalRepo.js'
import * as scanRunRepo from '../repos/scanRunRepo.js'
import * as projectChatService from './projectChatService.js'
import { createIdea, addCanvasItem } from './ideasService.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

/**
 * Phase E §10 — explicit type + source enums.
 * SQLite has no enforced enum; createProposal validates inline.
 */
export const VALID_TYPES = [
  'new_product', 'market_gap', 'feature', 'improvement',
  'ps_improvement', 'project_issue', 'project_enhancement', 'research', 'refactor',
]
export const VALID_SOURCES = [
  'open_scan',
  'dex_project_review', 'dex_ps_audit', 'dex_research',
  'ceo_request', 'specialist_surfaced',
]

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
  if (!VALID_TYPES.includes(data.type)) throw new ValidationError(`type must be one of: ${VALID_TYPES.join(', ')}`)
  if (!data.source?.trim()) throw new ValidationError('source is required')
  if (!VALID_SOURCES.includes(data.source.trim())) throw new ValidationError(`source must be one of: ${VALID_SOURCES.join(', ')}`)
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

  // Phase E §10 §6.4 — similarity detection runs async (fire-and-forget).
  // Dynamic import to avoid a circular load with dex/* services.
  import('./dex/proposalSimilarityService.js')
    .then(m => { try { m.detectAndCache(id) } catch (e) { console.warn('[proposals] similarity cache failed:', e.message) } })
    .catch(() => { /* module not yet loaded during early startup */ })

  return proposalRepo.findById(id)
}

const ALLOWED_UPDATE_FIELDS = [
  'title', 'type', 'source', 'summary', 'signal_strength',
  'evidence_json', 'analysis_json', 'target_project_id',
  'recommendation', 'recommendation_rationale', 'estimated_effort',
  'ceo_notes', 'status',
]

/**
 * Statuses allowed via updateProposal. The existing approve/reject/shelve
 * helpers continue to be the preferred path for their specific transitions;
 * direct status updates are gated to the post-chat closing path (§07).
 */
export const VALID_STATUSES = [
  'pending', 'approved', 'rejected', 'shelved', 'merged', 'split', 'closed_after_chat',
]

export function updateProposal(id, updates) {
  getProposal(id) // throws if missing
  if (updates.status !== undefined && !VALID_STATUSES.includes(updates.status)) {
    throw new ValidationError(`status must be one of: ${VALID_STATUSES.join(', ')}`)
  }
  if (updates.type !== undefined && !VALID_TYPES.includes(updates.type)) {
    throw new ValidationError(`type must be one of: ${VALID_TYPES.join(', ')}`)
  }
  if (updates.source !== undefined && !VALID_SOURCES.includes(updates.source)) {
    throw new ValidationError(`source must be one of: ${VALID_SOURCES.join(', ')}`)
  }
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
  if (!['feature', 'improvement', 'project_enhancement', 'project_issue', 'refactor', 'ps_improvement'].includes(proposal.type)) {
    throw new ValidationError('Only feature/improvement/project_enhancement/project_issue/refactor/ps_improvement proposals can be routed to Project Chat')
  }
  if (!proposal.target_project_id) {
    throw new ValidationError('target_project_id required to route to Project Chat')
  }
  const now = new Date().toISOString()
  const updateFields = { status: 'approved', reviewed_at: now }
  if (ceoNotes) updateFields.ceo_notes = ceoNotes
  proposalRepo.updateFields(id, updateFields)

  // Phase E §10 §7 — post the round-trip welcome into a NEW project-chat
  // session dedicated to this proposal. session_id must be populated so
  // the welcome appears in the UI (getSessionHistory filters by session).
  // Session title = "Proposal: <title>" so CEO can spot it in the session
  // list; source_proposal_id on the message links everything together,
  // and proposals.chat_session_id lets the proposal card deep-link back.
  const sessionId = writeProposalWelcome(proposal, id)
  if (sessionId) {
    proposalRepo.updateFields(id, { chat_session_id: sessionId })
  }

  return proposalRepo.findById(id)
}

function writeProposalWelcome(proposal, id) {
  try {
    const body = [
      `This conversation is about proposal **"${proposal.title}"**.`,
      `See Proposals tab → /proposals/${id} for full context.`,
      proposal.summary ? `\nSummary: ${proposal.summary}` : '',
    ].filter(Boolean).join('\n')
    const sessionTitle = `Proposal: ${proposal.title.slice(0, 60)}${proposal.title.length > 60 ? '…' : ''}`

    // session_type='proposal' keeps proposal sessions out of the generic
    // findActiveByProjectId(projectId, 'chat') lookup. Otherwise every
    // approval would make its own proposal session the project's "most
    // recent active chat" — polluting ensureSession() for the next new
    // generic chat. The sessions still appear in SessionHistoryDropdown
    // (which shows all session types).
    const session = projectChatService.createSession(proposal.target_project_id, {
      title: sessionTitle,
      sessionType: 'proposal',
    })
    projectChatService.addMessage(
      proposal.target_project_id,
      'assistant',
      body,
      { source: 'proposal_approval', proposal_id: id, proposal_title: proposal.title },
      session.id,
      id,
    )
    return session.id
  } catch (err) {
    console.warn('[proposals] project-chat welcome post failed:', err.message)
    return null
  }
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

/**
 * Phase E §10 §4.2 — merge N→1. Loops mergeProposals for each id so the
 * existing per-pair signal_strength + evidence combine logic applies to
 * each input.
 *
 * @param {string} primaryId
 * @param {string[]} mergeIds
 * @param {string|null} [rationale]
 * @returns {Object}                      the primary proposal after merges
 */
export function mergeProposalsMany(primaryId, mergeIds, rationale = null) {
  if (!primaryId) throw new ValidationError('primaryId required')
  if (!Array.isArray(mergeIds) || mergeIds.length === 0) {
    throw new ValidationError('mergeIds must be a non-empty array')
  }
  for (const id of mergeIds) {
    if (id === primaryId) continue
    mergeProposals(primaryId, id)
  }
  if (rationale) {
    const primary = getProposal(primaryId)
    const existingNotes = primary.ceo_notes || ''
    const stamped = `${existingNotes ? existingNotes + '\n' : ''}Merged ${mergeIds.length} proposal(s): ${rationale}`.slice(0, 4000)
    proposalRepo.updateFields(primaryId, { ceo_notes: stamped })
  }
  return getProposal(primaryId)
}

/**
 * Phase E §10 §4.3 — split a source proposal into N new derivatives. Each
 * new proposal carries merged_from_ids=[source_id] so the lineage is
 * traceable; source status → 'split'.
 *
 * @param {string} sourceId
 * @param {Array<{title:string, summary:string, type:string, evidence_json?:any, source?:string, signal_strength?:string}>} derivatives
 * @param {string|null} [rationale]
 * @returns {{source: Object, derivatives: Object[]}}
 */
export function splitProposal(sourceId, derivatives, rationale = null) {
  const source = getProposal(sourceId)
  if (!Array.isArray(derivatives) || derivatives.length === 0) {
    throw new ValidationError('derivatives must be a non-empty array')
  }
  const created = []
  for (const d of derivatives) {
    const p = createProposal({
      title: d.title,
      summary: d.summary,
      type: d.type,
      source: d.source || source.source,
      signal_strength: d.signal_strength || source.signal_strength || 'moderate',
      evidence_json: d.evidence_json ?? null,
      target_project_id: d.target_project_id ?? source.target_project_id ?? null,
    })
    proposalRepo.updateFields(p.id, { merged_from_ids: sourceId })
    created.push(proposalRepo.findById(p.id))
  }
  const notes = rationale ? `Split into ${created.length}: ${rationale}` : `Split into ${created.length}`
  proposalRepo.updateFields(sourceId, {
    status: 'split',
    ceo_notes: `${source.ceo_notes ? source.ceo_notes + '\n' : ''}${notes}`.slice(0, 4000),
  })
  return { source: getProposal(sourceId), derivatives: created }
}

/**
 * Phase E §10 §4.4 — append an evidence item to a proposal's evidence_json.
 *
 * @param {string} proposalId
 * @param {{kind:'url'|'file'|'note'|'audit_ref', value:string, note?:string}} evidence
 * @returns {Object}                       the updated proposal
 */
export function attachEvidence(proposalId, evidence) {
  if (!evidence || !evidence.kind || !evidence.value) {
    throw new ValidationError('evidence.kind and evidence.value required')
  }
  const allowedKinds = new Set(['url', 'file', 'note', 'audit_ref'])
  if (!allowedKinds.has(evidence.kind)) {
    throw new ValidationError(`evidence.kind must be one of: ${[...allowedKinds].join(', ')}`)
  }
  const proposal = getProposal(proposalId)
  let existing = []
  try { if (proposal.evidence_json) existing = JSON.parse(proposal.evidence_json) } catch { existing = [] }
  if (!Array.isArray(existing)) existing = []
  existing.push({ ...evidence, attached_at: new Date().toISOString() })
  proposalRepo.updateFields(proposalId, { evidence_json: JSON.stringify(existing) })
  return proposalRepo.findById(proposalId)
}

// ─── Stats ────────────────────────────────────────────────────────────────────

export function getProposalStats() {
  return proposalRepo.countByStatus()
}

export function getRecentScanActivity() {
  const runs = scanRunRepo.listAll({})
  return runs.length > 0 ? runs[0] : null
}
