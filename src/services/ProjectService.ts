/**
 * Project Pipeline frontend service — dashboard stats, approvals, projects.
 */

const API_BASE = '/api/ps'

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

export interface DashboardStats {
  totalProjects: number
  activeProjects: number
  pendingApprovals: number
  exploringIdeas: number
  tokenSpent: number
  tokenBudget: number
}

export interface PendingApproval {
  id: string
  type: 'brief'
  ideaId: string
  ideaName: string
  version: number
  createdAt: string
  content: {
    name: string
    description: string
    problem: string
    features: { must: string[]; should: string[]; could: string[]; wontHave: string[] }
    completionPct: number
  }
}

export interface ActivityItem {
  id: string
  type: 'idea_message' | 'brief' | 'project_update'
  ideaId?: string
  ideaName?: string
  projectId?: string
  projectName?: string
  role?: string
  content: string
  status?: string
  createdAt: string
}

export interface StageDefinition {
  key: string
  emoji: string
  label: string
}

export interface PipelineProject {
  id: string
  name: string
  stage: string
  status: string
  created_at: string
  updated_at: string
  token_budget: number | null
  token_spent: number
}

export interface ProjectDetail extends PipelineProject {
  brief: {
    id: string
    content: Record<string, unknown>
    status: string
    version: number
  } | null
  tasks: Array<{
    id: string
    title: string
    status: string
    department_name: string | null
    stage: string
  }>
  stageIndex: number
}

// ─── API Calls ──────────────────────────────────────────────────────────

export async function getDashboardStats(): Promise<DashboardStats> {
  return fetchJson('/dashboard/stats')
}

export async function getPendingApprovals(): Promise<PendingApproval[]> {
  const data = await fetchJson('/dashboard/approvals')
  return data.approvals
}

export async function getRecentActivity(): Promise<ActivityItem[]> {
  const data = await fetchJson('/dashboard/activity')
  return data.activity
}

export async function listPipelineProjects(): Promise<{ projects: PipelineProject[]; stages: StageDefinition[] }> {
  return fetchJson('/pipeline/projects')
}

export async function getProjectDetail(id: string): Promise<{ project: ProjectDetail; stages: StageDefinition[] }> {
  return fetchJson(`/pipeline/projects/${id}`)
}

export async function createProjectFromBrief(briefId: string): Promise<PipelineProject> {
  const data = await fetchJson('/pipeline/projects', {
    method: 'POST',
    body: JSON.stringify({ briefId }),
  })
  return data.project
}

export async function updatePipelineProject(id: string, updates: Partial<PipelineProject>): Promise<PipelineProject> {
  const data = await fetchJson(`/pipeline/projects/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
  return data.project
}
