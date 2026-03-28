/**
 * Task + Gate frontend service.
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

export interface Task {
  id: string
  project_id: string
  department_id: string | null
  title: string
  description: string | null
  stage: string
  status: 'queued' | 'in_progress' | 'review' | 'blocked' | 'done'
  priority: 'low' | 'medium' | 'high' | 'critical'
  token_estimate: number | null
  token_actual: number | null
  model_used: string | null
  created_at: string
  updated_at: string
  completed_at: string | null
  department_name: string | null
  project_name?: string | null
}

export interface KanbanData {
  columns: Record<string, Task[]>
  counts: Record<string, number>
}

export interface GateValidation {
  ok: boolean
  nextStage: string | null
  currentStage?: string
  gateName?: string
  gateNumber?: number | null
  checks?: Array<{ name: string; ok: boolean; reason?: string }>
}

export interface PendingGate {
  id: string
  projectId: string
  projectName: string
  message: string
  createdAt: string
}

// ─── Task operations ────────────────────────────────────────────────────

export async function getKanbanData(filters: Record<string, string> = {}): Promise<KanbanData> {
  return fetchJson(`/tasks/kanban?${new URLSearchParams(filters).toString()}`)
}

export async function createTask(params: {
  project_id: string
  title: string
  description?: string
  stage: string
  priority?: string
}): Promise<Task> {
  return fetchJson('/tasks', { method: 'POST', body: JSON.stringify(params) })
}

export async function updateTask(id: string, updates: Record<string, unknown>): Promise<Task> {
  return fetchJson(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(updates) })
}

export async function transitionTask(id: string, status: string): Promise<Task> {
  return fetchJson(`/tasks/${id}/transition`, { method: 'POST', body: JSON.stringify({ status }) })
}

export async function resetTask(id: string): Promise<{ ok: boolean; reason?: string; gitReverted?: boolean; filesRenamed?: boolean }> {
  return fetchJson(`/tasks/${id}/reset`, { method: 'POST' })
}

export async function deleteTask(id: string): Promise<void> {
  return fetchJson(`/tasks/${id}`, { method: 'DELETE' })
}

// ─── Gate operations ────────────────────────────────────────────────────

export async function validateGate(projectId: string): Promise<GateValidation> {
  return fetchJson(`/gates/validate/${projectId}`)
}

export async function requestGateAdvance(projectId: string, options?: { override?: boolean; rationale?: string }): Promise<{ ok: boolean; reason?: string }> {
  return fetchJson(`/gates/request/${projectId}`, { method: 'POST', body: JSON.stringify(options) })
}

export async function directAdvance(projectId: string, notes?: string): Promise<{ ok: boolean; fromStage?: string; toStage?: string; reason?: string }> {
  return fetchJson(`/gates/advance/${projectId}`, { method: 'POST', body: JSON.stringify({ notes }) })
}

export async function approveGate(projectId: string, notes?: string): Promise<{ ok: boolean; fromStage?: string; toStage?: string }> {
  return fetchJson(`/gates/approve/${projectId}`, { method: 'POST', body: JSON.stringify({ notes }) })
}

export async function rejectGate(projectId: string, reason: string): Promise<{ ok: boolean }> {
  return fetchJson(`/gates/reject/${projectId}`, { method: 'POST', body: JSON.stringify({ reason }) })
}

export async function getPendingGates(): Promise<PendingGate[]> {
  const data = await fetchJson('/gates/pending')
  return data.gates
}

export async function sendBackStage(projectId: string, reason: string): Promise<{ ok: boolean; fromStage?: string; toStage?: string }> {
  return fetchJson(`/gates/sendback/${projectId}`, { method: 'POST', body: JSON.stringify({ reason }) })
}

export async function getGateHistory(projectId: string): Promise<unknown[]> {
  const data = await fetchJson(`/gates/history/${projectId}`)
  return data.history
}
