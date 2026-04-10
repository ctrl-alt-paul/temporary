/**
 * Typed API client for the Validation/Playbooks/Prompts OS workflow
 * surface (Phase 4 hardening Pieces B1 + B2). Workflows cluster the raw
 * 58 definitions into ~27 task / operational / meta groupings so the
 * library UI is comprehensible. AI review runs at the workflow level.
 *
 * Server side: server/routes/osWorkflows.js
 *              server/services/osWorkflowQueryService.js
 *              server/services/osAiReviewService.js (reviewWorkflow*)
 */
import type {
  OsDefinitionType,
  OsDefinitionStatus,
  AiRecommendation,
  AiReviewMode,
  AiReviewSource,
  StreamHandlers,
} from './OsDefinitionService'

const API_BASE = '/api'

// ─── shared types ─────────────────────────────────────────────────────────

export type OsWorkflowCategory = 'task' | 'operational' | 'meta'

export type OsWorkflowMemberRole =
  | 'primary'
  | 'shared_common'
  | 'task_prompt'
  | 'cli_prompt'
  | 'runtime_module'
  | 'cross_cutting_validation'
  | 'parser_contract'
  | 'governance'
  | 'member'

export interface OsWorkflowMember {
  definition_id?: string
  key: string
  title?: string
  type?: OsDefinitionType
  domain?: string | null
  status?: OsDefinitionStatus
  current_version_number?: number | null
  role: OsWorkflowMemberRole
  missing: boolean
  runtime?: string
  contract_key?: string
}

export interface OsWorkflowSummary {
  id: string
  category: OsWorkflowCategory
  title: string
  emoji: string
  description: string
  department: string | null
  task_type: string | null
  member_count: number
  missing_count: number
  member_types: Partial<Record<OsDefinitionType, number>>
}

export interface OsWorkflowDetail extends OsWorkflowSummary {
  members: OsWorkflowMember[]
}

export interface OsWorkflowListResponse {
  workflows: OsWorkflowSummary[]
  counts: { task: number; operational: number; meta: number }
}

// ─── error envelope ───────────────────────────────────────────────────────

interface OsErrorEnvelope {
  error?: { code: string; message: string; details?: unknown; retryable?: boolean }
}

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

// ─── read endpoints ───────────────────────────────────────────────────────

export function listWorkflows(): Promise<OsWorkflowListResponse> {
  return osFetch<OsWorkflowListResponse>('/os/workflows')
}

export function getWorkflowDetail(id: string): Promise<{ workflow: OsWorkflowDetail }> {
  return osFetch<{ workflow: OsWorkflowDetail }>(`/os/workflows/${encodeURIComponent(id)}`)
}

// ─── evidence / validation / versions ─────────────────────────────────────

export interface WorkflowEvidenceAttempt {
  id: string
  source_type: string
  source_id: string | null
  project_id: string | null
  department_id: string | null
  stage: string | null
  engine_type: string | null
  engine_name: string | null
  model_used: string | null
  status: string
  started_at: string
  finished_at: string | null
  summary: string | null
  failure_reason: string | null
  cost_usd: number
  linked_member_key: string | null
  linked_member_title: string | null
}

export interface WorkflowEvidenceResponse {
  workflow_id: string
  total_attempts: number
  attempts: WorkflowEvidenceAttempt[]
}

export interface WorkflowValidationPerMember {
  definition_id: string
  key: string
  title: string
  status: {
    counts: { passed: number; failed: number; partial: number; not_evaluable: number }
    total: number
    pass_rate: number | null
    failure_rate: number | null
  }
  classification: {
    counts: Record<string, number>
    total_classified: number
  }
}

export interface WorkflowValidationSummary {
  workflow_id: string
  validation_member_count: number
  status: {
    counts: { passed: number; failed: number; partial: number; not_evaluable: number }
    total: number
    pass_rate: number | null
    failure_rate: number | null
  }
  classification: {
    counts: Record<string, number>
    total_classified: number
  }
  per_member: WorkflowValidationPerMember[]
  recent_failures: Array<{
    id: string
    validation_definition_id: string
    member_key: string
    member_title: string
    status: string
    classification: string | null
    summary: string | null
    created_at: string
  }>
}

export interface WorkflowVersionEntry {
  version_id: string
  definition_id: string
  member_key: string
  member_title: string
  member_type: string
  version_number: number
  content_format: string
  change_summary: string | null
  created_by: string | null
  created_at: string
  published_at: string | null
}

export interface WorkflowVersionsResponse {
  workflow_id: string
  total_versions: number
  versions: WorkflowVersionEntry[]
}

export function getWorkflowEvidence(id: string): Promise<WorkflowEvidenceResponse> {
  return osFetch<WorkflowEvidenceResponse>(`/os/workflows/${encodeURIComponent(id)}/evidence`)
}

export function getWorkflowValidationSummary(id: string): Promise<WorkflowValidationSummary> {
  return osFetch<WorkflowValidationSummary>(`/os/workflows/${encodeURIComponent(id)}/validation-summary`)
}

export function getWorkflowVersions(id: string): Promise<WorkflowVersionsResponse> {
  return osFetch<WorkflowVersionsResponse>(`/os/workflows/${encodeURIComponent(id)}/versions`)
}

// ─── review history ───────────────────────────────────────────────────────

export interface WorkflowReviewSummary {
  id: string
  workflow_id: string
  model: string | null
  mode: string
  scope: string
  status: 'running' | 'completed' | 'failed' | 'generating'
  source: string | null
  recommendation_count: number
  member_count: number
  has_changes: boolean
  error_message: string | null
  created_at: string
  completed_at: string | null
}

export interface WorkflowReviewDetail extends WorkflowReviewSummary {
  raw_text: string | null
  recommendations: WorkflowAiRecommendation[]
  report_markdown: string | null
  evidence_summary: { total_results?: number; member_count_with_evidence?: number } | null
  usage: { prompt_tokens: number; completion_tokens: number } | null
  changes: GenerateChangesResponse | null
  verdicts: VerifyReviewVerdict[] | null
  verify_changes: VerifyChangesResult | null
}

export function listWorkflowReviews(workflowId: string): Promise<{ workflow_id: string; reviews: WorkflowReviewSummary[] }> {
  return osFetch(`/os/workflows/${encodeURIComponent(workflowId)}/reviews`)
}

export function getWorkflowReview(reviewId: string): Promise<{ review: WorkflowReviewDetail }> {
  return osFetch(`/os/workflow-reviews/${encodeURIComponent(reviewId)}`)
}

// ─── generate changes (Path A stage 2) ────────────────────────────────────

export interface DiffLine {
  kind: 'unchanged' | 'added' | 'removed'
  line: string
}

export interface DefinitionChangeProposal {
  definition_id: string
  definition_key: string
  definition_title: string
  version_id: string
  version_number: number
  draft_version_id: string | null
  recommendation_count: number
  original: string
  edited: string | null
  diff: DiffLine[] | null
  error?: string
  usage: { prompt_tokens: number; completion_tokens: number } | null
}

export interface GenerateChangesResponse {
  review_id: string
  workflow_id: string
  changes: DefinitionChangeProposal[]
  total_definitions: number
  succeeded: number
  failed: number
}

export interface GenerateChangesProgress {
  status: 'processing' | 'completed' | 'failed'
  definition_key: string
  definition_title?: string
  current: number
  total: number
  error?: string
}

export interface GenerateChangesHandlers {
  onProgress: (event: GenerateChangesProgress) => void
  onDone: (result: GenerateChangesResponse) => void
  onError: (message: string) => void
}

/**
 * SSE streaming variant. Emits progress events per definition,
 * then a 'done' event with the full result.
 */
export function generateChanges(
  reviewId: string,
  acceptedIds: string[],
  handlers: GenerateChangesHandlers,
  model?: string | null,
): AbortController {
  const controller = new AbortController()
  fetch(`${API_BASE}/os/workflow-reviews/${encodeURIComponent(reviewId)}/generate-changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ accepted_ids: acceptedIds, model }),
    signal: controller.signal,
  }).then(async (res) => {
    if (!res.ok) {
      const errBody = await res.json().catch(() => null) as { error?: { message?: string } } | null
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
          let data: any
          try { data = JSON.parse(line.slice(6)) } catch { continue }
          if (currentEvent === 'progress') handlers.onProgress(data)
          else if (currentEvent === 'done') handlers.onDone(data)
          else if (currentEvent === 'error') handlers.onError(data?.error?.message ?? 'Generate changes failed')
        } else if (line.trim() === '') {
          currentEvent = 'message'
        }
      }
    }
  }).catch((err) => {
    if ((err as Error).name !== 'AbortError') {
      handlers.onError((err as Error).message ?? 'Generate changes failed')
    }
  })
  return controller
}

// ─── verification ─────────────────────────────────────────────────────────

export interface VerifyReviewVerdict {
  recommendation_id: string
  verdict: 'confirmed' | 'disputed' | 'needs_refinement' | 'unverified'
  evidence: string | null
  reasoning: string | null
  refinement: string | null
}

export interface VerifyReviewResult {
  verdicts: VerifyReviewVerdict[]
  raw_text?: string
  error?: string
}

export interface VerifyChangesFileVerdict {
  definition_key: string
  definition_id: string
  verdict: 'pass' | 'has_issues' | 'unverified'
  issues: string[]
}

export interface VerifyChangesResult {
  files: VerifyChangesFileVerdict[]
  cross_file: { verdict: string; issues: string[] } | null
  raw_text?: string
  error?: string
}

/** SSE streaming verification — avoids proxy timeouts. */
export function verifyReview(
  reviewId: string,
  handlers: { onChunk?: (text: string) => void; onDone: (result: VerifyReviewResult) => void; onError: (msg: string) => void },
  model?: string | null,
  recommendationIds?: string[],
): AbortController {
  return openVerificationStream(
    `/os/workflow-reviews/${encodeURIComponent(reviewId)}/verify-review`,
    { model, recommendation_ids: recommendationIds },
    handlers,
  )
}

/** SSE streaming verification — avoids proxy timeouts. */
export function verifyChanges(
  reviewId: string,
  handlers: { onChunk?: (text: string) => void; onDone: (result: VerifyChangesResult) => void; onError: (msg: string) => void },
  model?: string | null,
): AbortController {
  return openVerificationStream(
    `/os/workflow-reviews/${encodeURIComponent(reviewId)}/verify-changes`,
    { model },
    handlers,
  )
}

function openVerificationStream<T>(
  path: string,
  body: object,
  handlers: { onChunk?: (text: string) => void; onDone: (result: T) => void; onError: (msg: string) => void },
): AbortController {
  const controller = new AbortController()
  fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal: controller.signal,
  }).then(async (res) => {
    if (!res.ok) {
      const errBody = await res.json().catch(() => null) as { error?: { message?: string } } | null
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
          let data: any
          try { data = JSON.parse(line.slice(6)) } catch { continue }
          if (currentEvent === 'chunk' && handlers.onChunk) handlers.onChunk(data?.text ?? '')
          else if (currentEvent === 'done') handlers.onDone(data as T)
          else if (currentEvent === 'error') handlers.onError(data?.error?.message ?? 'Verification failed')
        } else if (line.trim() === '') {
          currentEvent = 'message'
        }
      }
    }
  }).catch((err) => {
    if ((err as Error).name !== 'AbortError') handlers.onError((err as Error).message ?? 'Verification failed')
  })
  return controller
}

/** Persist verify-changes results on a review. */
export function saveVerifyChanges(
  reviewId: string,
  result: VerifyChangesResult,
): Promise<{ review_id: string }> {
  return osFetch(`/os/workflow-reviews/${encodeURIComponent(reviewId)}/save-verify-changes`, {
    method: 'POST',
    body: JSON.stringify({ result }),
  })
}

/** Persist verification verdicts on a review so refinements survive navigation. */
export function saveVerdicts(
  reviewId: string,
  verdicts: VerifyReviewVerdict[],
): Promise<{ review_id: string; verdict_count: number }> {
  return osFetch(`/os/workflow-reviews/${encodeURIComponent(reviewId)}/verdicts`, {
    method: 'POST',
    body: JSON.stringify({ verdicts }),
  })
}

// ─── approve changes ──────────────────────────────────────────────────────

export interface ApproveChangesResult {
  review_id: string
  approved: Array<{
    definition_id: string
    definition_key: string
    draft_id?: string
    error?: string
    status: 'created' | 'failed'
  }>
}

export function approveChanges(
  reviewId: string,
  approvedDefinitionIds: string[],
): Promise<ApproveChangesResult> {
  return osFetch<ApproveChangesResult>(
    `/os/workflow-reviews/${encodeURIComponent(reviewId)}/approve-changes`,
    { method: 'POST', body: JSON.stringify({ approved_definition_ids: approvedDefinitionIds }) },
  )
}

// ─── second opinion ───────────────────────────────────────────────────────

export function requestSecondOpinion(
  reviewId: string,
  model?: string | null,
): Promise<WorkflowAiReviewResult> {
  return osFetch<WorkflowAiReviewResult>(
    `/os/workflow-reviews/${encodeURIComponent(reviewId)}/second-opinion`,
    { method: 'POST', body: JSON.stringify({ model }) },
  )
}

// ─── AI review ────────────────────────────────────────────────────────────

export interface WorkflowAiReviewInput {
  model?: string | null
  mode?: AiReviewMode
  scope?: 'none' | 'recent' | 'all' | 'specific'
}

export interface WorkflowAiRecommendation extends AiRecommendation {
  target_definition_id: string | null
  target_definition_key: string | null
}

export interface WorkflowAiReviewResult {
  workflow_id: string
  workflow_title: string
  model: string | null
  mode: AiReviewMode
  source: AiReviewSource
  generated_at: string
  recommendations: WorkflowAiRecommendation[]
  raw_text: string | null
  usage: { prompt_tokens: number; completion_tokens: number } | null
  notice: string | null
  evidence_summary: { attempts_included: number; validation_total: number } | null
  review_id?: string
  report_markdown?: string
}

export function reviewWorkflow(workflowId: string, input: WorkflowAiReviewInput = {}): Promise<WorkflowAiReviewResult> {
  return osFetch<WorkflowAiReviewResult>(`/os/workflows/${encodeURIComponent(workflowId)}/ai-review`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/**
 * SSE stream variant. Mirrors the streamAiReview helper in
 * OsDefinitionService but targets the workflow-scoped endpoint.
 */
export function streamWorkflowReview(
  workflowId: string,
  input: WorkflowAiReviewInput,
  handlers: StreamHandlers<WorkflowAiReviewResult>,
): AbortController {
  const controller = new AbortController()
  fetch(`${API_BASE}/os/workflows/${encodeURIComponent(workflowId)}/ai-review-stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(input),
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
            handlers.onDone(data as WorkflowAiReviewResult)
          } else if (currentEvent === 'error') {
            handlers.onError(data?.error?.message ?? 'Stream error')
          }
        } else if (line.trim() === '') {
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
