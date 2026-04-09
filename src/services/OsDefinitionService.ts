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

// ─── evidence layer (Phase 4.2) ────────────────────────────────────────────

export type OsAttemptStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'partial'
export type OsEngineType = 'openclaw' | 'claude-cli' | 'cursor' | 'manual' | 'system'
export type OsArtifactType =
  | 'session_transcript' | 'jsonl_log' | 'stdout_log' | 'stderr_log'
  | 'final_message' | 'git_diff' | 'test_report' | 'file_manifest'
  | 'parser_output' | 'search_results' | 'validation_result' | 'cost_record'
export type OsValidationStatus = 'passed' | 'failed' | 'partial' | 'not_evaluable'
export type OsDriftClassification =
  | 'execution_issue' | 'playbook_gap' | 'validation_gap' | 'prompt_gap' | 'infra_issue'

export interface OsAttemptSummary {
  id: string
  source_type: string
  source_id: string | null
  project_id: string | null
  department_id: string | null
  stage: string | null
  engine_type: OsEngineType | null
  engine_name: string | null
  model_used: string | null
  status: OsAttemptStatus
  started_at: string
  finished_at: string | null
  session_ref: string | null
  summary: string | null
  failure_reason: string | null
  cost_usd: number
}

export interface OsAttemptResultSummary {
  count: number
  latest_status: OsValidationStatus
  latest_classification: OsDriftClassification | null
}

export interface OsAttemptForDefinition extends OsAttemptSummary {
  result_summary: OsAttemptResultSummary | null
}

export interface OsArtifactSummary {
  id: string
  attempt_id: string
  artifact_type: OsArtifactType
  storage_type: 'db' | 'file' | 'ref'
  path_or_ref: string | null
  mime_type: string | null
  excerpt: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

export interface OsValidationResult {
  id: string
  attempt_id: string
  validation_definition_id: string
  status: OsValidationStatus
  classification: OsDriftClassification | null
  alignment_score: number | null
  confidence_score: number | null
  summary: string | null
  deviations: unknown
  missing_evidence: unknown
  recommended_action: unknown
  created_at: string
}

export interface OsAttemptDetail {
  attempt: OsAttemptSummary
  artifacts: OsArtifactSummary[]
  validation_results: OsValidationResult[]
}

export interface OsValidationSummary {
  definition_id: string
  status: {
    counts: { passed: number; failed: number; partial: number; not_evaluable: number }
    total: number
    pass_rate: number | null
    failure_rate: number | null
  }
  classification: {
    counts: Record<OsDriftClassification, number>
    total_classified: number
  }
  recent_failures: Array<OsValidationResult & { attempt: OsAttemptSummary | null }>
}

export interface OsAttemptListFilters {
  source_type?: string
  source_id?: string
  project_id?: string
  engine_type?: OsEngineType
  status?: OsAttemptStatus
  since?: string
  until?: string
}

function buildAttemptQuery(filters: OsAttemptListFilters): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(filters)) {
    if (v != null && v !== '') params.set(k, String(v))
  }
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

export function listAttempts(filters: OsAttemptListFilters = {}): Promise<{ attempts: OsAttemptSummary[] }> {
  return osFetch<{ attempts: OsAttemptSummary[] }>(`/os/attempts${buildAttemptQuery(filters)}`)
}

export function getAttemptDetail(id: string): Promise<OsAttemptDetail> {
  return osFetch<OsAttemptDetail>(`/os/attempts/${encodeURIComponent(id)}`)
}

export function getDefinitionAttempts(
  id: string,
  filters: Pick<OsAttemptListFilters, 'engine_type' | 'status' | 'since' | 'until'> = {},
): Promise<{ definition_id: string; attempts: OsAttemptForDefinition[] }> {
  return osFetch(`/os/definitions/${encodeURIComponent(id)}/attempts${buildAttemptQuery(filters)}`)
}

export function getDefinitionValidationSummary(id: string): Promise<OsValidationSummary> {
  return osFetch<OsValidationSummary>(
    `/os/definitions/${encodeURIComponent(id)}/validation-summary`
  )
}

export function getArtifactDetail(id: string): Promise<{ artifact: OsArtifactSummary }> {
  return osFetch<{ artifact: OsArtifactSummary }>(`/os/artifacts/${encodeURIComponent(id)}`)
}

export function getValidationResultDetail(id: string): Promise<{ validation_result: OsValidationResult }> {
  return osFetch(`/os/validation-results/${encodeURIComponent(id)}`)
}

// ─── mutating endpoints (Phase 4.3) ────────────────────────────────────────

export interface CreateDraftInput {
  content_body?: string
  content_format?: 'markdown' | 'json' | 'text'
  metadata?: Record<string, unknown>
  change_summary?: string
  created_by?: string
}

export interface UpdateDraftInput {
  content_body?: string
  content_format?: 'markdown' | 'json' | 'text'
  metadata?: Record<string, unknown> | null
  change_summary?: string
}

export interface PublishVersionInput {
  expected_current_version_id?: string | null
}

export interface CreateBindingInput {
  binding_type: OsBindingType
  department_id?: string | null
  stage?: string | null
  task_type?: string | null
  runtime_type?: string | null
  engine_type?: string | null
  project_id?: string | null
  priority?: number
}

export interface UpdateBindingInput {
  binding_type?: OsBindingType
  department_id?: string | null
  stage?: string | null
  task_type?: string | null
  runtime_type?: string | null
  engine_type?: string | null
  project_id?: string | null
  priority?: number
  active?: boolean
}

export interface DiffOp {
  kind: 'unchanged' | 'added' | 'removed'
  line: string
}

export interface DiffPayload {
  definition: { id: string; key: string; type: OsDefinitionType }
  base: OsDefinitionVersion | null
  head: OsDefinitionVersion
  format: 'markdown' | 'json' | 'text'
  same: boolean
  lines: DiffOp[]
  summary: { added: number; removed: number; unchanged: number }
}

/** Create a new draft version under a definition. */
export function createDraftVersion(definitionId: string, input: CreateDraftInput = {}): Promise<{ version: OsDefinitionVersion }> {
  return osFetch(`/os/definitions/${encodeURIComponent(definitionId)}/versions`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** Edit an existing draft version. Rejects edits to published versions server-side. */
export function updateDraftVersion(versionId: string, input: UpdateDraftInput): Promise<{ version: OsDefinitionVersion }> {
  return osFetch(`/os/definition-versions/${encodeURIComponent(versionId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

/** Publish a draft version, optionally guarded by expected_current_version_id. */
export function publishDraftVersion(versionId: string, input: PublishVersionInput = {}): Promise<{ version: OsDefinitionVersion }> {
  return osFetch(`/os/definition-versions/${encodeURIComponent(versionId)}/publish`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** Archive a definition (preserves all version history). */
export function archiveDefinition(definitionId: string): Promise<{ definition: OsDefinitionSummary }> {
  return osFetch(`/os/definitions/${encodeURIComponent(definitionId)}/archive`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

/** Fetch a structured diff between a draft version and the published baseline. */
export function getVersionDiff(versionId: string, against: 'published' = 'published'): Promise<DiffPayload> {
  return osFetch(`/os/definition-versions/${encodeURIComponent(versionId)}/diff?against=${against}`)
}

/** Create a new binding for a definition. */
export function createBinding(definitionId: string, input: CreateBindingInput): Promise<{ binding: OsBinding }> {
  return osFetch(`/os/definitions/${encodeURIComponent(definitionId)}/bindings`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** Patch an existing binding. */
export function updateBinding(bindingId: string, input: UpdateBindingInput): Promise<{ binding: OsBinding }> {
  return osFetch(`/os/bindings/${encodeURIComponent(bindingId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

/** Remove a binding. */
export function deleteBinding(bindingId: string): Promise<{ ok: true }> {
  return osFetch(`/os/bindings/${encodeURIComponent(bindingId)}`, {
    method: 'DELETE',
  })
}

// ─── AI review (Phase 4.4) ─────────────────────────────────────────────────

export type AiReviewMode = 'default' | 'critique' | 'tighten'
export type AiReviewSource = 'llm' | 'stub'
export type AiRecommendationKind =
  | 'edit_content' | 'add_section' | 'remove_section' | 'note' | 'rewrite'

export interface AiRecommendation {
  id: string
  kind: AiRecommendationKind
  title: string
  description: string
  target: string | null
}

export interface AiReviewResult {
  definition_id: string
  definition_key: string
  model: string | null
  mode: AiReviewMode
  scope: string | null
  source: AiReviewSource
  generated_at: string
  recommendations: AiRecommendation[]
  raw_text: string | null
  usage: { prompt_tokens: number; completion_tokens: number } | null
  notice: string | null
  evidence_summary: { attempts_included: number; validation_total: number } | null
}

export interface AiReviewInput {
  model?: string | null
  mode?: AiReviewMode
  scope?: 'recent' | 'all' | 'specific'
}

export interface AiDraftInput {
  content_body?: string
  applied_recommendation_ids?: string[]
  change_summary?: string
  created_by?: string
}

export interface AiApplyInput {
  recommendations: AiRecommendation[]
  original_content?: string
  model?: string | null
  change_summary?: string
  created_by?: string
}

export interface AiApplyResult {
  version: OsDefinitionVersion
  applied_count: number
  usage: { prompt_tokens: number; completion_tokens: number } | null
}

/** Trigger an AI review against a definition. Sync — used by tests + non-streaming clients. */
export function reviewDefinition(definitionId: string, input: AiReviewInput = {}): Promise<AiReviewResult> {
  return osFetch<AiReviewResult>(`/os/definitions/${encodeURIComponent(definitionId)}/ai-review`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/**
 * Backwards-compatible: create a draft from a supplied content_body.
 * Stores the body verbatim — no model in the loop. Use applyAiRecommendations
 * for the real "apply these to the published content" path.
 */
export function createAiDraft(definitionId: string, input: AiDraftInput): Promise<{ version: OsDefinitionVersion }> {
  return osFetch(`/os/definitions/${encodeURIComponent(definitionId)}/ai-draft`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** Sync apply: runs the second LLM call and creates a draft with the edited body. */
export function applyAiRecommendations(definitionId: string, input: AiApplyInput): Promise<AiApplyResult> {
  return osFetch<AiApplyResult>(`/os/definitions/${encodeURIComponent(definitionId)}/ai-apply`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

// ─── streaming variants ────────────────────────────────────────────────────

export interface StreamHandlers<TDone> {
  onChunk: (text: string) => void
  onDone: (envelope: TDone) => void
  onError: (message: string) => void
}

/**
 * Open an SSE connection to /ai-review-stream and dispatch chunks +
 * final envelope to the supplied handlers. Returns an AbortController
 * the caller can use to cancel mid-stream.
 */
export function streamAiReview(
  definitionId: string,
  input: AiReviewInput,
  handlers: StreamHandlers<AiReviewResult>,
): AbortController {
  return openSseStream(
    `/os/definitions/${encodeURIComponent(definitionId)}/ai-review-stream`,
    input,
    handlers as StreamHandlers<unknown>,
  ) as AbortController
}

/**
 * Open an SSE connection to /ai-apply-stream. Chunks contain the
 * streaming edited content; the final 'done' event carries the
 * persisted draft.
 */
export function streamAiApply(
  definitionId: string,
  input: AiApplyInput,
  handlers: StreamHandlers<AiApplyResult>,
): AbortController {
  return openSseStream(
    `/os/definitions/${encodeURIComponent(definitionId)}/ai-apply-stream`,
    input,
    handlers as StreamHandlers<unknown>,
  )
}

/**
 * Tiny SSE consumer that POSTs JSON, reads `event:` + `data:` lines,
 * and dispatches chunk / done / error events. Mirrors the established
 * pattern from ProjectChatService.
 */
function openSseStream(
  path: string,
  body: object,
  handlers: StreamHandlers<unknown>,
): AbortController {
  const controller = new AbortController()
  fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal: controller.signal,
  }).then(async (res) => {
    if (!res.ok) {
      const errBody = await res.json().catch(() => null) as OsErrorEnvelope | null
      handlers.onError(errBody?.error?.message ?? `HTTP ${res.status}`)
      return
    }
    const reader = res.body?.getReader()
    if (!reader) { handlers.onError('No response body'); return }

    const decoder = new TextDecoder()
    let buffer = ''
    let currentEvent = 'message'

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line.startsWith('event: ')) {
          currentEvent = line.slice(7).trim()
        } else if (line.startsWith('data: ')) {
          const raw = line.slice(6)
          let data: any
          try { data = JSON.parse(raw) } catch { continue }
          if (currentEvent === 'chunk') {
            handlers.onChunk(typeof data?.text === 'string' ? data.text : '')
          } else if (currentEvent === 'done') {
            handlers.onDone(data)
          } else if (currentEvent === 'error') {
            handlers.onError(data?.error?.message ?? 'Stream error')
          }
        } else if (line.trim() === '') {
          // Blank line ends an event — reset event name to default
          currentEvent = 'message'
        }
      }
    }
  }).catch((err) => {
    if ((err as Error).name !== 'AbortError') {
      handlers.onError((err as Error).message ?? 'Stream failed')
    }
  })
  return controller
}
