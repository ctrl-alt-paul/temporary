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
  slug?: string
  github_repo?: string
  github_push_enabled?: boolean
  github_push_pending?: boolean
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
    status_reason?: string
    started_at?: string
    last_session_key?: string
    last_attempt?: number
    model_used?: string
    token_actual?: number
    created_at?: string
    updated_at?: string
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
  engine_override?: string | null
  model_engine_override?: string | null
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

// ─── Build Engine & Default Model ────────────────────────────────────────

export interface BuildEngineConfig {
  engine: BuildEngine
  default_model: string | null
}

export async function getBuildEngine(projectId: string): Promise<BuildEngineConfig> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/build-engine`)
  return { engine: data.engine as BuildEngine, default_model: data.default_model ?? null }
}

// Update engine and/or default model — only provided fields are changed
export async function setBuildEngine(
  projectId: string,
  updates: { engine?: BuildEngine; default_model?: string | null },
): Promise<BuildEngineConfig> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/build-engine`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  })
  return { engine: data.engine as BuildEngine, default_model: data.default_model ?? null }
}

export interface EngineModel {
  id: string
  label: string
  group?: string
}

export type EngineModelsMap = Record<string, EngineModel[]>

export async function getEngineModels(): Promise<EngineModelsMap> {
  const data = await fetchJson('/engines/models')
  return data.engines
}

// ─── Execution Settings ─────────────────────────────────────────────────

export interface ExecutionSettings {
  timeout_enabled: boolean
  timeout_minutes: number
  auto_retry_enabled: boolean
  auto_retry_max: number
}

export async function getExecutionSettings(projectId: string): Promise<ExecutionSettings> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/execution-settings`)
  return data.settings
}

export async function updateExecutionSettings(projectId: string, settings: Partial<ExecutionSettings>): Promise<ExecutionSettings> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/execution-settings`, {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
  return data.settings
}

// ─── Analytics ──────────────────────────────────────────────────────────

export interface AnalyticsSummary {
  total_tasks: number
  done_tasks: number
  blocked_tasks: number
  queued_tasks: number
  total_cost: number
  total_tokens_input: number
  total_tokens_output: number
  total_attempts: number
  total_duration_s: number
  completion_rate: number
  first_pass_rate: number
  quality_score: number
}

export interface StageAnalytics {
  stage: string
  task_count: number
  done_count: number
  stage_cost: number
  stage_tokens: number
  avg_duration_s: number
}

export interface EngineAnalytics {
  engine: string
  task_count: number
  total_cost: number
  avg_cost: number
  avg_duration_s: number
}

export interface TaskAnalytics {
  id: string
  title: string
  stage: string
  status: string
  department_id: string
  engine_override: string | null
  model_override: string | null
  attempt_count: number
  task_cost: number | null
  task_tokens: number | null
  started_at: string | null
  completed_at: string | null
  last_session_key: string | null
}

export interface ProjectAnalytics {
  summary: AnalyticsSummary
  stages: StageAnalytics[]
  engines: EngineAnalytics[]
  tasks: TaskAnalytics[]
}

export async function getProjectAnalytics(projectId: string): Promise<ProjectAnalytics> {
  return fetchJson(`/pipeline/projects/${projectId}/analytics`)
}

// ─── Dex Review ─────────────────────────────────────────────────────────

export interface DexReviewScorecard {
  task: string
  engine: string
  score: number
  notes: string
}

export interface DexReviewSummary {
  overall_score: number
  total_cost: number
  total_tokens: number
  total_duration_s: number
  first_pass_rate: number
  rejection_rate: number
  top_issues: string[]
  recommendations: string[]
}

export interface DexReview {
  id: string
  project_id: string
  scorecard: DexReviewScorecard[]
  summary: DexReviewSummary
  assessment: string
  created_at: string
}

export async function getProjectReview(projectId: string): Promise<DexReview | null> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/review`)
  return data.review
}

export async function triggerDexReview(projectId: string): Promise<DexReview> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/dex-review`, { method: 'POST' })
  return data.review
}

// ─── GitHub API ─────────────────────────────────────────────────────────

export async function createGithubRepo(projectId: string): Promise<{ ok: boolean; repo: string }> {
  return fetchJson(`/github/create/${projectId}`, { method: 'POST' })
}

export async function linkGithubRepo(projectId: string, repoUrl: string): Promise<{ ok: boolean; repo: string }> {
  return fetchJson(`/github/link/${projectId}`, { method: 'POST', body: JSON.stringify({ repoUrl }) })
}

export async function disconnectGithub(projectId: string): Promise<{ ok: boolean }> {
  return fetchJson(`/github/disconnect/${projectId}`, { method: 'POST' })
}

export async function pushToGithub(projectId: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson(`/github/push/${projectId}`, { method: 'POST' })
}

export async function setGithubAutoPush(projectId: string, enabled: boolean): Promise<{ ok: boolean }> {
  return fetchJson(`/github/auto-push/${projectId}`, { method: 'POST', body: JSON.stringify({ enabled }) })
}

export async function getGithubBranchInfo(projectId: string): Promise<{ currentBranch: string | null; activeStageBranch: string | null }> {
  return fetchJson(`/github/branch/${projectId}`)
}

// ─── Import API ─────────────────────────────────────────────────────────

export interface ImportAssessment {
  tech_stack: string[]
  runtime_type: string
  file_count: number
  test_coverage: string
  entry_points: string[]
  dependencies: { production: number; dev: number }
  issues: Array<{ severity: string; issue: string }>
  suggested_actions: string[]
}

export async function checkImportDuplicate(params: { path?: string; githubRepo?: string }): Promise<{ duplicate: boolean; existingProject?: { id: string; name: string } }> {
  return fetchJson('/import/check-duplicate', { method: 'POST', body: JSON.stringify(params) })
}

export async function scanGithubRepo(repoUrl: string, mode: 'claude' | 'basic' = 'claude'): Promise<{ assessment: ImportAssessment; clonedPath: string; slug: string }> {
  return fetchJson('/import/scan-github', { method: 'POST', body: JSON.stringify({ repoUrl, mode }) })
}

export async function scanCodebase(path: string, mode: 'claude' | 'basic' = 'claude'): Promise<{ assessment: ImportAssessment }> {
  return fetchJson('/import/scan', { method: 'POST', body: JSON.stringify({ path, mode }) })
}

export async function importFromGithub(params: { repoUrl: string; name?: string; assessment: ImportAssessment; startStage?: string }): Promise<{ project: PipelineProject }> {
  return fetchJson('/import/github', { method: 'POST', body: JSON.stringify(params) })
}

export async function importFromLocal(params: { path: string; name?: string; assessment: ImportAssessment; startStage?: string }): Promise<{ project: PipelineProject }> {
  return fetchJson('/import/local', { method: 'POST', body: JSON.stringify(params) })
}

// ─── Manual Work API ────────────────────────────────────────────────────

export interface ManualCommit {
  hash: string
  subject: string
  author: string
  date: string
}

export async function detectManualWork(projectId: string): Promise<{ commits: ManualCommit[] }> {
  return fetchJson(`/manual-work/detect/${projectId}`)
}

export async function syncManualWork(projectId: string): Promise<{ commits: number; tasks: Array<{ id: string; title: string }> }> {
  return fetchJson(`/manual-work/sync/${projectId}`, { method: 'POST' })
}

export async function checkUncommittedChanges(projectId: string): Promise<{ hasChanges: boolean; fileCount?: number }> {
  return fetchJson(`/manual-work/check/${projectId}`)
}

export async function claimTask(taskId: string): Promise<{ task: any }> {
  return fetchJson(`/tasks/${taskId}/claim`, { method: 'POST' })
}

export async function unclaimTask(taskId: string): Promise<{ task: any }> {
  return fetchJson(`/tasks/${taskId}/unclaim`, { method: 'POST' })
}

export async function completeManualTask(taskId: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson(`/tasks/${taskId}/complete-manual`, { method: 'POST' })
}
