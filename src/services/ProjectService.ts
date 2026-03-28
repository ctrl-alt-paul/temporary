/**
 * Project Pipeline frontend service — dashboard stats, approvals, projects.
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

export type BuildEngine = 'openclaw' | 'claude-code' | 'cursor' | 'auto'

export interface PipelineProject {
  id: string
  name: string
  stage: string
  status: string
  created_at: string
  updated_at: string
  token_budget: number | null
  token_spent: number
  build_engine: BuildEngine
}

export interface ProjectDetail extends PipelineProject {
  ideaId?: string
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
    engine_override: string | null
    model_override: string | null
    department_id: string | null
    task_type: string | null
    priority: string
    description: string | null
    sort_order: number | null
    validation_attempts: number
    qa_round: number | null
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

// ─── File Explorer ──────────────────────────────────────────────────────

export interface FileTreeNode {
  name: string
  type: 'dir' | 'file'
  path: string
  size?: number
  binary?: boolean
  children?: FileTreeNode[]
}

export interface FileContent {
  content: string | null
  binary: boolean
  size: number
  truncated?: boolean
}

export async function getProjectFileTree(projectId: string): Promise<FileTreeNode | null> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/files`)
  return data.tree ?? null
}

export async function getProjectFileContent(projectId: string, filePath: string): Promise<FileContent | null> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/file-content?path=${encodeURIComponent(filePath)}`)
  return data ?? null
}

// ─── Stage Settings ─────────────────────────────────────────────────────

export interface StageSetting {
  model_override: string | null
  approval_mode: 'manual' | 'auto'
  qa_bug_routing?: 'pause' | 'auto'
  wireframe_mode?: 'off' | 'manual' | 'auto'
}

export type StageSettingsMap = Record<string, StageSetting>

export async function getStageSettings(projectId: string): Promise<StageSettingsMap> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/stage-settings`)
  return data.settings
}

export async function updateStageSettings(projectId: string, settings: StageSettingsMap): Promise<StageSettingsMap> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/stage-settings`, {
    method: 'PUT',
    body: JSON.stringify({ settings }),
  })
  return data.settings
}

export async function getQaBugRouting(projectId: string): Promise<'pause' | 'auto'> {
  const data = await fetchJson(`/projects/${projectId}/qa-routing`)
  return data.routing === 'auto' ? 'auto' : 'pause'
}

export async function setQaBugRouting(projectId: string, routing: 'pause' | 'auto'): Promise<void> {
  await fetchJson(`/projects/${projectId}/qa-routing`, {
    method: 'PUT',
    body: JSON.stringify({ routing }),
  })
}

// ─── Published URL ──────────────────────────────────────────────────────

export async function updatePublishedUrl(projectId: string, url: string): Promise<void> {
  await fetchJson(`/pipeline/projects/${projectId}/published-url`, {
    method: 'PUT',
    body: JSON.stringify({ url }),
  })
}

// ─── Return to Ideas ────────────────────────────────────────────────────

export async function returnToIdeas(projectId: string): Promise<{ ok: boolean; ideaId: string | null }> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/return-to-ideas`, {
    method: 'POST',
  })
  return data
}

export async function archiveProject(projectId: string): Promise<{ ok: boolean; projectName?: string; reason?: string }> {
  return fetchJson(`/pipeline/projects/${projectId}/archive`, { method: 'POST' })
}

export async function unarchiveProject(projectId: string): Promise<{ ok: boolean; projectName?: string; reason?: string }> {
  return fetchJson(`/pipeline/projects/${projectId}/unarchive`, { method: 'POST' })
}

export async function deleteProject(projectId: string): Promise<{ ok: boolean; projectName?: string; reason?: string }> {
  return fetchJson(`/pipeline/projects/${projectId}/delete`, { method: 'DELETE' })
}

export async function updateTask(taskId: string, updates: Record<string, unknown>) {
  const res = await fetchJson(`/api/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(updates) })
  return res.task
}

// ─── Build Engine ───────────────────────────────────────────────────────

export async function getBuildEngine(projectId: string): Promise<BuildEngine> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/build-engine`)
  return data.engine as BuildEngine
}

export async function setBuildEngine(projectId: string, engine: BuildEngine): Promise<BuildEngine> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/build-engine`, {
    method: 'PUT',
    body: JSON.stringify({ engine }),
  })
  return data.engine as BuildEngine
}

export interface EngineModel {
  id: string
  label: string
}

export type EngineModelsMap = Record<string, EngineModel[]>

export async function getEngineModels(): Promise<EngineModelsMap> {
  const data = await fetchJson('/engines/models')
  return data.engines
}
