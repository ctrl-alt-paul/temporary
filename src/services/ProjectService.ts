/**
 * Project Pipeline frontend service — dashboard stats, approvals, projects.
 * Type definitions live in @/types/project and are re-exported for backward compatibility.
 * @module services/ProjectService
 */

import { fetchJson } from './apiClient'

// Re-export all types for backward compatibility
export type {
  BuildEngine, BuildEngineConfig, EngineModel, EngineModelsMap,
  DashboardStats, PendingApproval, ActivityItem,
  StageDefinition, PipelineProject, ProjectDetail,
  FileTreeNode, FileContent,
  StageSetting, StageSettingsMap, ExecutionSettings,
  AnalyticsSummary, StageAnalytics, EngineAnalytics, TaskAnalytics, ProjectAnalytics,
  DexReviewScorecard, DexReviewSummary, DexReview,
  ImportAssessment, ManualCommit,
} from '@/types/project'

import type {
  BuildEngine, BuildEngineConfig, EngineModelsMap,
  DashboardStats, PendingApproval, ActivityItem,
  StageDefinition, PipelineProject, ProjectDetail,
  FileTreeNode, FileContent,
  StageSettingsMap, ExecutionSettings,
  ProjectAnalytics,
  DexReview, ImportAssessment, ManualCommit,
} from '@/types/project'

// ─── API Calls ──────────────────────────────────────────────────────────

export async function getDashboardStats(): Promise<DashboardStats> {
  return fetchJson('/dashboard/stats')
}

export async function getPendingApprovals(): Promise<PendingApproval[]> {
  const data = await fetchJson('/dashboard/approvals')
  return data.approvals
}

export interface DashboardProposal {
  id: string
  type: string
  title: string
  proposalType: string
  signalStrength: string
  source: string
  summary: string
  recommendation: string | null
  createdAt: string
}

export async function getPendingProposals(): Promise<DashboardProposal[]> {
  const data = await fetchJson<{ proposals: DashboardProposal[] }>('/dashboard/proposals')
  return data.proposals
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

export async function getProjectFileTree(projectId: string): Promise<FileTreeNode | null> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/files`)
  return data.tree ?? null
}

export async function getProjectFileContent(projectId: string, filePath: string): Promise<FileContent | null> {
  const data = await fetchJson(`/pipeline/projects/${projectId}/file-content?path=${encodeURIComponent(filePath)}`)
  return data ?? null
}

// ─── Docs Folder Listing ────────────────────────────────────────────────

export type ProjectDocEntry = {
  name: string
  path: string
  mtime: string
  size: number
}
export type DocsFolder = 'reports' | 'qa' | 'smoke-reports'

export async function listProjectDocsFolder(
  projectId: string,
  folder: DocsFolder,
): Promise<ProjectDocEntry[]> {
  const data = await fetchJson(
    `/pipeline/projects/${projectId}/docs/list?folder=${folder}`,
  )
  return data.files ?? []
}

// ─── Stage Settings ─────────────────────────────────────────────────────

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

export type DeleteProjectResult = {
  ok: boolean
  projectName?: string
  reason?: string
  runningTasks?: number
  folderRemoved?: boolean
  forced?: boolean
}

/**
 * Delete a project. On a tasks-running block the server returns 400 with
 * `{ ok:false, reason, runningTasks }` — we read the body and return it
 * (rather than throwing) so the UI can offer a "force delete anyway"
 * second-step confirmation without losing the error details.
 */
export async function deleteProject(
  projectId: string,
  options: { keepFolder?: boolean; force?: boolean } = {},
): Promise<DeleteProjectResult> {
  const params = new URLSearchParams()
  if (options.keepFolder) params.set('keep_folder', 'true')
  if (options.force) params.set('force', 'true')
  const qs = params.toString() ? `?${params.toString()}` : ''

  const res = await fetch(`/api/pipeline/projects/${projectId}/delete${qs}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
  })
  const body = await res.json().catch(() => ({ ok: false, reason: `HTTP ${res.status}` }))
  return body as DeleteProjectResult
}

export async function updateTask(taskId: string, updates: Record<string, unknown>) {
  const res = await fetchJson(`/api/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(updates) })
  return res.task
}

// ─── Build Engine & Default Model ────────────────────────────────────────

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

export async function getEngineModels(): Promise<EngineModelsMap> {
  const data = await fetchJson('/engines/models')
  return data.engines
}

// ─── Execution Settings ─────────────────────────────────────────────────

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

export async function getProjectAnalytics(projectId: string): Promise<ProjectAnalytics> {
  return fetchJson(`/pipeline/projects/${projectId}/analytics`)
}

// ─── Dex Review ─────────────────────────────────────────────────────────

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

export async function detectManualWork(projectId: string): Promise<{ commits: ManualCommit[] }> {
  return fetchJson(`/manual-work/detect/${projectId}`)
}

export async function syncManualWork(projectId: string): Promise<{ commits: number; tasks: Array<{ id: string; title: string }> }> {
  return fetchJson(`/manual-work/sync/${projectId}`, { method: 'POST' })
}

export async function checkUncommittedChanges(projectId: string): Promise<{ hasChanges: boolean; fileCount?: number }> {
  return fetchJson(`/manual-work/check/${projectId}`)
}

export async function claimTask(taskId: string): Promise<{ task: Record<string, unknown> }> {
  return fetchJson(`/tasks/${taskId}/claim`, { method: 'POST' })
}

export async function unclaimTask(taskId: string): Promise<{ task: Record<string, unknown> }> {
  return fetchJson(`/tasks/${taskId}/unclaim`, { method: 'POST' })
}

export async function completeManualTask(taskId: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson(`/tasks/${taskId}/complete-manual`, { method: 'POST' })
}
