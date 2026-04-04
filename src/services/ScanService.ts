/**
 * Scan frontend service — API calls for scan runs and scan profiles.
 */

import { fetchJson } from './apiClient'

// ─── Types ─────────────────────────────────────────────────────────────────

export type ScanMode = 'open' | 'competitive' | 'feature'
export type ScanDepth = 'quick' | 'deep'
export type ScanStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
export type ScanSchedule = 'hourly' | 'daily' | 'weekly' | 'monthly' | string | null
export type TriggerType = 'manual' | 'scheduled' | 'auto_escalation'

export interface ScanRun {
  id: string
  mode: ScanMode
  depth: ScanDepth
  config_json: string
  status: ScanStatus
  proposals_found: number
  proposals_created: number
  cost_usd: number
  tokens_input: number
  tokens_output: number
  result_summary: string | null
  error: string | null
  trigger_type: string
  started_at: string | null
  finished_at: string | null
  completed_at: string | null
  created_at: string
}

export interface ScanProfile {
  id: string
  name: string
  mode: ScanMode
  depth: ScanDepth
  config_json: string
  schedule: string | null
  budget_cap_usd: number
  enabled: number
  last_run_at: string | null
  next_run_at: string | null
  created_at: string
  updated_at: string
}

// ─── Scan Runs API ────────────────────────────────────────────────────────

export async function listScans(filters?: {
  mode?: string
  status?: string
}): Promise<ScanRun[]> {
  const params = new URLSearchParams()
  if (filters?.mode) params.set('mode', filters.mode)
  if (filters?.status) params.set('status', filters.status)
  const qs = params.toString()
  const data = await fetchJson<{ scans: ScanRun[] }>(`/scans${qs ? `?${qs}` : ''}`)
  return data.scans
}

export async function getScan(id: string): Promise<ScanRun> {
  const data = await fetchJson<{ scan: ScanRun }>(`/scans/${id}`)
  return data.scan
}

export async function runScan(
  mode: ScanMode,
  depth: ScanDepth,
  config: Record<string, unknown>,
  model?: string | null
): Promise<ScanRun> {
  const data = await fetchJson<{ scan: ScanRun }>('/scans/run', {
    method: 'POST',
    body: JSON.stringify({ mode, depth, config, model: model || undefined }),
  })
  return data.scan
}

export async function cancelScan(id: string): Promise<ScanRun> {
  const data = await fetchJson<{ scan: ScanRun }>(`/scans/${id}/cancel`, {
    method: 'POST',
  })
  return data.scan
}

// ─── Scan Profiles API ────────────────────────────────────────────────────

export async function listProfiles(): Promise<ScanProfile[]> {
  const data = await fetchJson<{ profiles: ScanProfile[] }>('/scan-profiles')
  return data.profiles
}

export async function createProfile(body: {
  name: string
  mode: ScanMode
  depth?: ScanDepth
  config_json: string | Record<string, unknown>
  schedule?: string
  budget_cap_usd?: number
}): Promise<ScanProfile> {
  const data = await fetchJson<{ profile: ScanProfile }>('/scan-profiles', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return data.profile
}

export async function updateProfile(
  id: string,
  body: Partial<ScanProfile>
): Promise<ScanProfile> {
  const data = await fetchJson<{ profile: ScanProfile }>(`/scan-profiles/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
  return data.profile
}

export async function deleteProfile(id: string): Promise<void> {
  await fetchJson(`/scan-profiles/${id}`, { method: 'DELETE' })
}

export async function runProfile(id: string): Promise<ScanRun> {
  const data = await fetchJson<{ scan: ScanRun }>(`/scan-profiles/${id}/run`, {
    method: 'POST',
  })
  return data.scan
}
