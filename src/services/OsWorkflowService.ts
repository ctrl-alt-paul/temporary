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

// ─── AI review ────────────────────────────────────────────────────────────

export interface WorkflowAiReviewInput {
  model?: string | null
  mode?: AiReviewMode
  scope?: 'recent' | 'all' | 'specific'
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
