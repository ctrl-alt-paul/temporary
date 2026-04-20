/**
 * Task + Gate frontend service.
 */

import { fetchJson } from './apiClient'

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
  requirementText?: string
  taskCount?: number
  doneCount?: number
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
  status?: string
  department_id?: string
  task_type?: string
}): Promise<Task> {
  return fetchJson('/tasks', { method: 'POST', body: JSON.stringify(params) })
}

export async function updateTask(id: string, updates: Record<string, unknown>): Promise<Task> {
  return fetchJson(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(updates) })
}

export async function transitionTask(id: string, status: string): Promise<Task> {
  return fetchJson(`/tasks/${id}/transition`, { method: 'POST', body: JSON.stringify({ status }) })
}

export async function resetTask(id: string): Promise<{ ok: boolean; reason?: string; gitReverted?: boolean; filesRenamed?: boolean; gitSkipReason?: string }> {
  return fetchJson(`/tasks/${id}/reset`, { method: 'POST' })
}

export async function deleteTask(id: string): Promise<void> {
  return fetchJson(`/tasks/${id}`, { method: 'DELETE' })
}

/** Run a task (trigger execution). */
export async function runTask(taskId: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson(`/tasks/${taskId}/run`, { method: 'POST' })
}

/** Abort a running task. */
export async function abortTask(taskId: string): Promise<void> {
  return fetchJson(`/tasks/${taskId}/abort`, { method: 'POST' })
}

/** Get attempt history for a task. */
export async function getTaskAttempts(taskId: string): Promise<{ attempts: Array<{ attempt: number; status: string; cost_usd: number; tokens_output: number; result_text: string | null; session_key: string }> }> {
  return fetchJson(`/tasks/${taskId}/attempts`)
}

/**
 * Compact meta for the latest task run attempt. When has_attempt is false,
 * the task hasn't run yet — `planned.specialist` tells you who's on deck.
 */
export interface TaskLatestDecision {
  has_attempt: boolean
  // Populated only when has_attempt is true
  attempt_number?: number
  status?: string
  specialist?: string
  specialist_label?: string
  tier?: number | null
  engine?: string | null
  model?: string | null
  duration_min?: number | null
  cost_usd?: number
  tokens_input?: number
  tokens_output?: number
  session_id?: string | null
  fallback_used?: boolean
  // Populated only when has_attempt is false
  planned?: { specialist: string; specialist_label: string }
}

/** Compact run metadata for the task card meta line. */
export async function getTaskLatestDecision(taskId: string): Promise<TaskLatestDecision> {
  return fetchJson(`/tasks/${taskId}/latest-decision`)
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
