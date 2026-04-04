/**
 * Market Validation frontend service — typed API calls for validation reports.
 */

import { fetchJson } from './apiClient'

// ─── Types ──────────────────────────────────────────────────────────────────

export type ValidationRecommendation =
  | 'pursue' | 'park' | 'kill'
  | 'monetise_now' | 'monetise_after' | 'pivot' | 'open_source' | 'shelve'

export type Confidence = 'high' | 'medium' | 'low'
export type BuildEffort = 'small' | 'medium' | 'large'
export type Sentiment = 'positive' | 'negative' | 'mixed'
export type ConfidenceAdjustment = 'raise' | 'maintain' | 'lower'
export type ValidationDepth = 'standard' | 'deep'

export interface CompetitorEntry {
  name: string
  url: string
  pricing: string
  strengths: string
  weaknesses: string
}

export interface DemandSignal {
  source: string
  url: string
  detail: string
  sentiment: Sentiment
}

export interface CompetitorsData {
  entries: CompetitorEntry[]
  your_position: string
  gap_summary: string
}

export interface DemandData {
  signals: DemandSignal[]
  signal_quality: string
  sustained_demand: boolean
}

export interface TargetUsersData {
  primary: string
  secondary: string
  current_solution: string
  willingness_to_pay: string
  gap_for_projects: string
}

export interface MonetisationData {
  models: string[]
  pricing_benchmarks: string
  recommended_strategy: string
  pricing_rationale: string
  free_vs_paid_split: string
  revenue_estimate: string
}

export interface GoToMarketData {
  channels: string[]
  communities: string[]
  launch_sequence: string
  minimum_viable_launch: string
  pre_launch_requirements: string
}

export interface EffortData {
  build_effort: BuildEffort
  key_challenges: string[]
  maintenance_burden: string
  market_size_proxy: string
  roi_estimate: string
}

export interface RisksData {
  technical: string[]
  market: string[]
  execution: string[]
  regulatory: string[]
}

export interface ChallengeData {
  competitor_challenges: string
  demand_challenges: string
  monetisation_challenges: string
  go_to_market_challenges: string
  overlooked_risks: string[]
  confidence_adjustment: ConfidenceAdjustment
  adjusted_recommendation: string
}

export interface ReportData {
  competitors: CompetitorsData
  demand: DemandData
  target_users: TargetUsersData
  monetisation: MonetisationData
  go_to_market: GoToMarketData
  effort_vs_opportunity: EffortData
  risks: RisksData
  recommendation: ValidationRecommendation
  confidence: Confidence
  rationale: string
  next_steps: string[]
  challenges?: ChallengeData
}

export interface ValidationReport {
  id: string
  proposal_id: string | null
  idea_id: string | null
  project_id: string | null
  status: 'running' | 'completed' | 'failed'
  depth: ValidationDepth
  report_json: string | null
  recommendation: ValidationRecommendation | null
  confidence: Confidence | null
  cost_usd: number | null
  tokens_input: number | null
  tokens_output: number | null
  model_used: string | null
  search_queries_used: number | null
  created_at: string
  completed_at: string | null
}

// ─── Helpers ────────────────────────────────────────────────────────────────

export function parseReportData(report: ValidationReport): ReportData | null {
  if (!report.report_json) return null
  try { return JSON.parse(report.report_json) } catch { return null }
}

export const RECOMMENDATION_LABELS: Record<ValidationRecommendation, string> = {
  pursue: 'Pursue',
  park: 'Park',
  kill: 'Kill',
  monetise_now: 'Monetise Now',
  monetise_after: 'Monetise After',
  pivot: 'Pivot',
  open_source: 'Open Source',
  shelve: 'Shelve',
}

export const RECOMMENDATION_COLORS: Record<ValidationRecommendation, string> = {
  pursue: 'green',
  monetise_now: 'green',
  park: 'amber',
  monetise_after: 'amber',
  kill: 'red',
  shelve: 'red',
  pivot: 'cyan',
  open_source: 'purple',
}

// ─── API ────────────────────────────────────────────────────────────────────

export async function getReport(id: string): Promise<ValidationReport> {
  const data = await fetchJson<{ report: ValidationReport }>(`/market-validations/${id}`)
  return data.report
}

export async function getReportForProject(projectId: string): Promise<ValidationReport | null> {
  const data = await fetchJson<{ report: ValidationReport | null }>(`/market-validations/project/${projectId}`)
  return data.report
}

export async function getReportForProposal(proposalId: string): Promise<ValidationReport | null> {
  const data = await fetchJson<{ report: ValidationReport | null }>(`/market-validations/proposal/${proposalId}`)
  return data.report
}

export async function getReportsForProposal(proposalId: string): Promise<ValidationReport[]> {
  const data = await fetchJson<{ reports: ValidationReport[] }>(`/market-validations/proposal/${proposalId}`)
  return data.reports || []
}

export async function getReportForIdea(ideaId: string): Promise<ValidationReport | null> {
  const data = await fetchJson<{ report: ValidationReport | null }>(`/market-validations/idea/${ideaId}`)
  return data.report
}

export async function triggerForProposal(
  proposalId: string,
  depth: ValidationDepth = 'standard',
  model?: string | null
): Promise<{ report_id: string; status: string }> {
  return fetchJson(`/market-validations/proposal/${proposalId}`, {
    method: 'POST',
    body: JSON.stringify({ depth, model: model || undefined }),
  })
}

export async function triggerForProject(
  projectId: string,
  depth: ValidationDepth = 'standard',
  model?: string | null
): Promise<{ report_id: string; status: string }> {
  return fetchJson(`/market-validations/project/${projectId}`, {
    method: 'POST',
    body: JSON.stringify({ depth, model: model || undefined }),
  })
}

export async function triggerForIdea(
  ideaId: string,
  depth: ValidationDepth = 'standard',
  model?: string | null
): Promise<{ report_id: string; status: string }> {
  return fetchJson(`/market-validations/idea/${ideaId}`, {
    method: 'POST',
    body: JSON.stringify({ depth, model: model || undefined }),
  })
}

export async function triggerStandalone(
  description: string,
  depth: ValidationDepth = 'standard',
  model?: string | null
): Promise<{ report_id: string; status: string }> {
  return fetchJson('/market-validations/standalone', {
    method: 'POST',
    body: JSON.stringify({ description, depth, model: model || undefined }),
  })
}
