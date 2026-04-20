/**
 * Proposal frontend service — API calls for discovery proposals.
 */

import { fetchJson } from './apiClient'

// ─── Types ─────────────────────────────────────────────────────────────────

export type ProposalType =
  | 'new_product' | 'market_gap' | 'feature' | 'improvement'
  | 'ps_improvement' | 'project_issue' | 'project_enhancement'
  | 'research' | 'refactor'
export type ProposalStatus =
  | 'pending' | 'approved' | 'rejected' | 'shelved'
  | 'merged' | 'split' | 'closed_after_chat'
/** Source is convention in the DB (no enum), but these are the known values. */
export type ProposalSource =
  | 'open_scan'
  | 'dex_project_review' | 'dex_ps_audit' | 'dex_research'
  | 'ceo_request' | 'specialist_surfaced'
  | (string & {}) // tolerate unknown sources without breaking the type
export type SignalStrength = 'weak' | 'moderate' | 'strong'
export type Recommendation = 'explore' | 'build' | 'watch' | 'skip'
export type EffortSize = 'small' | 'medium' | 'large'
export type ApproveRoute = 'ideas_lab' | 'project_chat'

export interface Proposal {
  id: string
  title: string
  type: ProposalType
  status: ProposalStatus
  source: string
  signal_strength: SignalStrength
  summary: string
  evidence_json: string | null
  analysis_json: string | null
  target_project_id: string | null
  target_idea_id: string | null
  recommendation: Recommendation | null
  recommendation_rationale: string | null
  estimated_effort: EffortSize | null
  scan_run_id: string | null
  merged_into_id: string | null
  merged_from_ids: string | null
  ceo_notes: string | null
  validation_id: string | null
  model_used: string | null
  similar_to_json: string | null
  chat_session_id: string | null
  created_at: string
  reviewed_at: string | null
}

/** One entry in proposals.similar_to_json — populated by proposalSimilarityService. */
export interface SimilarityMatch {
  id: string
  title: string
  score: number
}

export function parseSimilarity(json: string | null): SimilarityMatch[] {
  if (!json) return []
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v : []
  } catch { return [] }
}

export interface ProposalStats {
  pending: number
  approved: number
  rejected: number
  shelved: number
  total: number
}

export interface EvidenceItem {
  // Scan-style fields (open_scan proposals)
  url?: string
  title?: string
  source?: string
  relevance?: string
  date?: string
  // Dex-style fields (review / audit / research proposals). Spec §10 §6.6.
  // kind='note' → free-text evidence (value is usually file:line or a sentence)
  // kind='url'  → URL (same as classic url field)
  // kind='file' → file path
  // kind='audit_ref' → audit_log row id (clickable navigation TODO)
  kind?: 'note' | 'url' | 'file' | 'audit_ref'
  value?: string
  note?: string
}

export interface AnalysisData {
  target_users?: string
  existing_solutions?: string[]
  gap?: string
  monetisation_angle?: string
  risks?: string[]
  suggested_features?: string[]
}

// ─── Helpers ───────────────────────────────────────────────────────────────

export function parseEvidence(json: string | null): EvidenceItem[] {
  if (!json) return []
  try { return JSON.parse(json) } catch { return [] }
}

/**
 * Pick which evidence renderer ProposalDetail should use for a given source.
 * Dex-filed project-review proposals carry {kind, value, note?} items;
 * PS-audit proposals carry audit refs; everything else uses the legacy
 * scan renderer. Spec §10 §6.6.
 */
export function pickEvidenceRenderer(source: string | null | undefined): 'review' | 'audit' | 'generic' {
  if (source === 'dex_project_review') return 'review'
  if (source === 'dex_ps_audit') return 'audit'
  return 'generic'
}

const MERGE_BADGE_SCORE_FLOOR = 0.5

/**
 * Given a proposal's similar_to_json and a lookup of other proposals' status,
 * return the top match that is still "open" (pending or approved) above the
 * merge-badge threshold. Returns null when no actionable dupe exists.
 * Spec §10 §6.4.
 */
export function pickMergeBadgeMatch(
  similarJson: string | null,
  statusById: (id: string) => string | undefined,
): SimilarityMatch | null {
  const matches = parseSimilarity(similarJson).filter(m => m.score >= MERGE_BADGE_SCORE_FLOOR)
  for (const m of matches) {
    const status = statusById(m.id)
    if (status === 'pending' || status === 'approved') return m
  }
  return null
}

export function parseAnalysis(json: string | null): AnalysisData | null {
  if (!json) return null
  try { return JSON.parse(json) } catch { return null }
}

/** Shorten long model IDs for display: `anthropic/claude-sonnet-4-6` → `Sonnet 4.6` */
export function formatModelName(model: string): string {
  // Handle provider/model format
  const name = model.includes('/') ? model.split('/').pop()! : model

  // Known Claude model patterns
  const claudeMatch = name.match(/claude-(\w+)-(\d+)-(\d+)/)
  if (claudeMatch) {
    const variant = claudeMatch[1].charAt(0).toUpperCase() + claudeMatch[1].slice(1)
    return `${variant} ${claudeMatch[2]}.${claudeMatch[3]}`
  }

  // Fallback: just return the last segment, cleaned up
  return name.replace(/^claude-/, '').replace(/-/g, ' ')
}

// ─── Constants ─────────────────────────────────────────────────────────────

export const TYPE_LABELS: Record<ProposalType, string> = {
  new_product: 'New Product',
  market_gap: 'Market Gap',
  feature: 'Feature',
  improvement: 'Improvement',
  ps_improvement: 'PS Improvement',
  project_issue: 'Project Issue',
  project_enhancement: 'Project Enhancement',
  research: 'Research',
  refactor: 'Refactor',
}

export const SOURCE_LABELS: Record<string, string> = {
  open_scan: 'Market scan',
  dex_project_review: 'Project review',
  dex_ps_audit: 'PS audit',
  dex_research: 'Research',
  ceo_request: 'CEO request',
  specialist_surfaced: 'Specialist',
}

export const SIGNAL_LABELS: Record<SignalStrength, string> = {
  strong: 'STRONG',
  moderate: 'MOD',
  weak: 'WEAK',
}

export const RECOMMENDATION_LABELS: Record<Recommendation, string> = {
  explore: 'Explore',
  build: 'Build',
  watch: 'Watch',
  skip: 'Skip',
}

export const EFFORT_LABELS: Record<EffortSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
}

// ─── API ───────────────────────────────────────────────────────────────────

export async function listProposals(filters?: {
  status?: string
  type?: string
  project_id?: string
}): Promise<Proposal[]> {
  const params = new URLSearchParams()
  if (filters?.status) params.set('status', filters.status)
  if (filters?.type) params.set('type', filters.type)
  if (filters?.project_id) params.set('project_id', filters.project_id)
  const qs = params.toString()
  const data = await fetchJson<{ proposals: Proposal[] }>(`/proposals${qs ? `?${qs}` : ''}`)
  return data.proposals
}

export async function getProposal(id: string): Promise<Proposal> {
  const data = await fetchJson<{ proposal: Proposal }>(`/proposals/${id}`)
  return data.proposal
}

export async function getStats(): Promise<ProposalStats> {
  const data = await fetchJson<{ stats: ProposalStats }>('/proposals/stats')
  return data.stats
}

export async function createProposal(body: Partial<Proposal>): Promise<Proposal> {
  const data = await fetchJson<{ proposal: Proposal }>('/proposals', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return data.proposal
}

export async function approveProposal(
  id: string,
  route: ApproveRoute,
  ceoNotes?: string
): Promise<Proposal> {
  const data = await fetchJson<{ proposal: Proposal }>(`/proposals/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ route, ceo_notes: ceoNotes }),
  })
  return data.proposal
}

export async function rejectProposal(id: string, reason?: string): Promise<Proposal> {
  const data = await fetchJson<{ proposal: Proposal }>(`/proposals/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
  return data.proposal
}

export async function shelveProposal(id: string): Promise<Proposal> {
  const data = await fetchJson<{ proposal: Proposal }>(`/proposals/${id}/shelve`, {
    method: 'POST',
  })
  return data.proposal
}

/** Revert an approved/rejected/shelved proposal back to pending. */
export async function reopenProposal(id: string): Promise<Proposal> {
  const data = await fetchJson<{ proposal: Proposal }>(`/proposals/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'pending' }),
  })
  return data.proposal
}

export async function mergeProposals(targetId: string, sourceId: string): Promise<Proposal> {
  const data = await fetchJson<{ proposal: Proposal }>(`/proposals/${sourceId}/merge`, {
    method: 'POST',
    body: JSON.stringify({ target_id: targetId }),
  })
  return data.proposal
}

export async function listScans(filters?: {
  mode?: string
  status?: string
}): Promise<Array<{ id: string; mode: string; status: string; proposals_found: number; cost_usd: number; started_at: string; finished_at: string | null }>> {
  const params = new URLSearchParams()
  if (filters?.mode) params.set('mode', filters.mode)
  if (filters?.status) params.set('status', filters.status)
  const qs = params.toString()
  const data = await fetchJson<{ scans: Array<{ id: string; mode: string; status: string; proposals_found: number; cost_usd: number; started_at: string; finished_at: string | null }> }>(`/scans${qs ? `?${qs}` : ''}`)
  return data.scans
}
