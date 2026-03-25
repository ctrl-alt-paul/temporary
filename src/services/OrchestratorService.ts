/**
 * Orchestrator frontend service — prompt building, task generation, deliverables, costs.
 */

const API_BASE = '/api'

async function fetchJson(path: string, opts?: RequestInit) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }))
    throw new Error(err.error || `HTTP ${res.status}`)
  }
  return res.json()
}

// ─── Types ──────────────────────────────────────────────────────────────

export interface TaskPrompt {
  prompt: string
  sessionKey: string
  task: Record<string, unknown>
  department: Record<string, unknown> | null
  model: string | null
}

export interface TaskGenerationPrompt {
  prompt: string
  sessionKey: string
  project: Record<string, unknown>
  briefContent: Record<string, unknown>
}

export interface TaskGenerationResult {
  created: Array<{ id: string; title: string; department_id: string; stage: string; priority: string }>
  warnings: string[]
  total: number
}

export interface Deliverable {
  id: string
  task_id: string
  project_id: string
  department_id: string | null
  content: string
  summary: string | null
  model_used: string | null
  session_key: string | null
  tokens_input: number
  tokens_output: number
  cost_usd: number
  status: 'pending_review' | 'approved' | 'rejected' | 'revision_requested'
  ceo_notes: string | null
  created_at: string
  reviewed_at: string | null
  files_json?: string | null
  validation_json?: string | null
  task_title?: string
  task_stage?: string
  department_name?: string | null
}

export interface CostSummary {
  total_input: number
  total_output: number
  total_cost: number
  totalTokens: number
  deliverable_count: number
  budget: number | null
  byDepartment: Array<{
    department: string | null
    tokens_input: number
    tokens_output: number
    cost_usd: number
    deliverable_count: number
  }>
}

// ─── API ────────────────────────────────────────────────────────────────

export async function getTaskPrompt(taskId: string): Promise<TaskPrompt> {
  return fetchJson(`/orchestrator/task-prompt/${taskId}`)
}

export async function getTaskGenerationPrompt(projectId: string): Promise<TaskGenerationPrompt> {
  return fetchJson(`/orchestrator/generate-prompt/${projectId}`)
}

export async function createTasksFromGeneration(projectId: string, llmResponse: string): Promise<TaskGenerationResult> {
  return fetchJson('/orchestrator/create-tasks', {
    method: 'POST',
    body: JSON.stringify({ projectId, llmResponse }),
  })
}

export async function createDeliverable(params: {
  task_id: string; project_id: string; department_id?: string;
  content: string; summary?: string; model_used?: string;
  session_key?: string; tokens_input?: number; tokens_output?: number; cost_usd?: number; files_json?: string;
}): Promise<Deliverable> {
  const data = await fetchJson('/deliverables', { method: 'POST', body: JSON.stringify(params) })
  return data.deliverable
}

export async function getTaskDeliverable(taskId: string): Promise<Deliverable | null> {
  const data = await fetchJson(`/deliverables/task/${taskId}`)
  return data.deliverable
}

export async function getProjectDeliverables(projectId: string): Promise<Deliverable[]> {
  const data = await fetchJson(`/deliverables/project/${projectId}`)
  return data.deliverables
}

export async function reviewDeliverable(id: string, decision: string, notes?: string): Promise<Deliverable | null> {
  const data = await fetchJson(`/deliverables/${id}/review`, {
    method: 'POST',
    body: JSON.stringify({ decision, notes }),
  })
  return data.deliverable
}

export async function getProjectCosts(projectId: string): Promise<CostSummary> {
  return fetchJson(`/orchestrator/costs/${projectId}`)
}

export async function getModelPricing(model: string): Promise<{ input: number; output: number } | null> {
  const data = await fetchJson(`/orchestrator/pricing/${encodeURIComponent(model)}`)
  return data.pricing
}

// ─── Engineering Build System API ───────────────────────────────────────

export interface ValidationCheck {
  name: string
  passed: boolean
  detail: string
  required?: boolean
  output?: string
}

export interface ValidationResult {
  passed: boolean
  checks: ValidationCheck[]
  error: string | null
}

export interface EngineeringCompletionResult {
  passed: boolean
  blocked: boolean
  validationResult: ValidationResult
  commitResult: { ok: boolean; hash: string | null; message?: string; error?: string } | null
  feedback: string | null
}

export interface FileManifestEntry {
  path: string
  action: 'created' | 'modified' | 'deleted'
}

export async function processEngineeringCompletion(taskId: string): Promise<EngineeringCompletionResult> {
  return fetchJson(`/engineering/complete/${taskId}`, { method: 'POST' })
}

export async function approveEngineeringTask(taskId: string): Promise<{ ok: boolean; tagResult: { ok: boolean; tag: string | null } }> {
  return fetchJson(`/engineering/approve/${taskId}`, { method: 'POST' })
}

export async function rejectEngineeringTaskRevert(taskId: string, notes?: string): Promise<{ ok: boolean }> {
  return fetchJson(`/engineering/reject-revert/${taskId}`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  })
}

export async function rejectEngineeringTaskNotes(taskId: string, notes?: string): Promise<{ ok: boolean }> {
  return fetchJson(`/engineering/reject-notes/${taskId}`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  })
}

export async function setupProjectScaffolding(projectId: string): Promise<{
  dirResult: { path: string; dbPath: string }
  gitResult: { ok: boolean; message?: string; error?: string }
}> {
  return fetchJson(`/engineering/scaffold/${projectId}`, { method: 'POST' })
}

export async function runValidation(taskId: string): Promise<ValidationResult> {
  return fetchJson(`/validation/run/${taskId}`, { method: 'POST' })
}

export async function getFileManifest(projectId: string): Promise<FileManifestEntry[]> {
  const data = await fetchJson(`/validation/files/${projectId}`)
  return data.files
}
