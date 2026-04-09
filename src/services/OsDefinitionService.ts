/**
 * Typed API client for the Validation/Playbooks/Prompts OS read-only
 * inventory endpoints. Backs the Phase 4.1 Playbooks library + detail UI.
 *
 * Server side: server/routes/osInventory.js (read) + osDefinitions.js
 * (mutating, used by later tasks). All calls go through the standard
 * `/api` proxy.
 */

const API_BASE = '/api'

// ─── shared response types ─────────────────────────────────────────────────

export type OsDefinitionType = 'playbook' | 'prompt' | 'validation' | 'parser_contract' | 'governance'
export type OsDefinitionStatus = 'draft' | 'published' | 'archived'
export type OsBindingType =
  | 'task_execution' | 'project_chat' | 'ideas_lab' | 'market_validation'
  | 'gate' | 'manual_work' | 'qa'

export interface OsDefinitionSummary {
  id: string
  type: OsDefinitionType
  key: string
  title: string
  domain: string | null
  status: OsDefinitionStatus
  current_version_id: string | null
  created_at: string
  updated_at: string
}

export interface OsDefinitionVersion {
  id: string
  definition_id: string
  version_number: number
  content_format: 'markdown' | 'json' | 'text'
  content_body: string
  metadata: Record<string, unknown> | null
  change_summary: string | null
  created_by: string | null
  created_at: string
  published_at: string | null
}

export interface OsBinding {
  id: string
  definition_id: string
  binding_type: OsBindingType
  department_id: string | null
  stage: string | null
  task_type: string | null
  runtime_type: string | null
  engine_type: string | null
  project_id: string | null
  priority: number
  active: boolean
}

export interface OsDefinitionDetail {
  definition: OsDefinitionSummary
  current_version: OsDefinitionVersion | null
  usage: { binding_count: number }
}

export interface OsInventorySummary {
  counts: {
    definitions_total: number
    playbooks: number
    prompts: number
    validations: number
    parser_contracts: number
    governance: number
    bindings: number
    active_contracts: number
  }
}

export interface OsListFilters {
  type?: OsDefinitionType
  domain?: string
  status?: OsDefinitionStatus
  search?: string
}

// ─── error envelope ────────────────────────────────────────────────────────

interface OsErrorEnvelope {
  error?: {
    code: string
    message: string
    details?: unknown
    retryable?: boolean
  }
}

/**
 * The OS routes return a structured error envelope (see 10-api-surface.md).
 * Surface the message field as a regular Error so existing react-query
 * error UIs render it the same way as legacy services.
 */
async function osFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as OsErrorEnvelope
    const message = body?.error?.message ?? `HTTP ${res.status}`
    const err = new Error(message) as Error & { code?: string; status?: number }
    err.code = body?.error?.code
    err.status = res.status
    throw err
  }
  return (await res.json()) as T
}

function buildQuery(filters: OsListFilters): string {
  const params = new URLSearchParams()
  if (filters.type)   params.set('type', filters.type)
  if (filters.domain) params.set('domain', filters.domain)
  if (filters.status) params.set('status', filters.status)
  if (filters.search) params.set('search', filters.search)
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

// ─── read endpoints ────────────────────────────────────────────────────────

export function getInventorySummary(): Promise<OsInventorySummary> {
  return osFetch<OsInventorySummary>('/os/inventory/summary')
}

export function listDefinitions(filters: OsListFilters = {}): Promise<{ definitions: OsDefinitionSummary[] }> {
  return osFetch<{ definitions: OsDefinitionSummary[] }>(`/os/definitions${buildQuery(filters)}`)
}

export function getDefinitionDetail(id: string): Promise<OsDefinitionDetail> {
  return osFetch<OsDefinitionDetail>(`/os/definitions/${encodeURIComponent(id)}`)
}

export function getDefinitionBindings(id: string): Promise<{ bindings: OsBinding[] }> {
  return osFetch<{ bindings: OsBinding[] }>(`/os/definitions/${encodeURIComponent(id)}/bindings`)
}

export function getDefinitionVersions(id: string): Promise<{ versions: OsDefinitionVersion[] }> {
  return osFetch<{ versions: OsDefinitionVersion[] }>(`/os/definitions/${encodeURIComponent(id)}/versions`)
}

export interface OsParserContract {
  id: string
  definition_id: string
  contract_key: string
  marker_format: string | null
  pattern: string | null
  schema: unknown
  failure_protocol: unknown
  side_effects: unknown
  active: boolean
}

export function listParserContracts(): Promise<{ contracts: OsParserContract[] }> {
  return osFetch<{ contracts: OsParserContract[] }>('/os/contracts')
}
