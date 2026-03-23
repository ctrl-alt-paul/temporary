/**
 * Department frontend service — org chart data, config updates, playbooks.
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

export interface Department {
  id: string
  name: string
  role: string
  model_primary: string | null
  model_secondary: string | null
  token_budget: number | null
  is_active: boolean
  sort_order: number
  playbook: Record<string, unknown> | null
  created_at: string
  updated_at: string
}

export interface DepartmentStats {
  tasks: {
    total: number
    completed: number
    in_progress: number
    queued: number
    tokens_used: number
  }
  activeProjects: Array<{
    id: string
    name: string
    stage: string
    status: string
  }>
}

export interface DepartmentUpdates {
  name?: string
  role?: string
  model_primary?: string | null
  model_secondary?: string | null
  token_budget?: number | null
  is_active?: boolean
}

// ─── API Calls ──────────────────────────────────────────────────────────

export async function listDepartments(): Promise<Department[]> {
  const data = await fetchJson('/departments')
  return data.departments
}

export async function getDepartment(id: string): Promise<{ department: Department; stats: DepartmentStats }> {
  return fetchJson(`/departments/${id}`)
}

export async function updateDepartment(id: string, updates: DepartmentUpdates): Promise<Department> {
  const data = await fetchJson(`/departments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
  return data.department
}

export async function getPlaybook(id: string): Promise<Record<string, unknown> | null> {
  const data = await fetchJson(`/departments/${id}/playbook`)
  return data.playbook
}

export async function updatePlaybook(id: string, playbook: Record<string, unknown>): Promise<Record<string, unknown>> {
  const data = await fetchJson(`/departments/${id}/playbook`, {
    method: 'PUT',
    body: JSON.stringify(playbook),
  })
  return data.playbook
}
