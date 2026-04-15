/**
 * Work Queue frontend service — API calls for job scheduling and management.
 */

import { fetchJson } from './apiClient'

// ─── Types ─────────────────────────────────────────────────────────────────

export type JobType = 'task' | 'pipeline' | 'scan' | 'generate_tasks' | 'general' | 'system'
export type ScheduleType = 'immediate' | 'once' | 'recurring'
export type JobPriority = 'critical' | 'high' | 'medium' | 'low'
export type JobStatus = 'queued' | 'scheduled' | 'running' | 'completed' | 'failed' | 'cancelled' | 'paused'

export interface WorkQueueJob {
  id: string
  type: JobType
  project_id: string | null
  task_id: string | null
  title: string
  description: string | null
  priority: JobPriority
  status: JobStatus
  schedule_type: ScheduleType
  cron_expression: string | null
  scheduled_at: string | null
  timezone: string
  estimated_duration_min: number
  budget_cap_usd: number | null
  actual_cost_usd: number
  model_override: string | null
  notify_on_complete: string | null
  notify_summary: string | null
  config_json: string | null
  result_json: string | null
  error: string | null
  retry_count: number
  max_retries: number
  last_run_at: string | null
  next_run_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
  created_by: string
  /** Stable key for calendar rendering — equals id for real jobs, composite for virtual occurrences */
  occurrence_id: string
  /** Set to the parent job id for virtual recurring occurrences, null otherwise */
  _parent_job_id: string | null
  /** True for generated future occurrences of recurring jobs */
  _virtual: boolean
}

export interface JobRunLog {
  id: string
  job_id: string
  status: string
  started_at: string
  completed_at: string | null
  duration_sec: number | null
  actual_cost_usd: number
  model_used: string | null
  result_summary: string | null
  error: string | null
  output_json: string | null
}

export interface CreateJobInput {
  type: JobType
  title: string
  description?: string
  project_id?: string
  task_id?: string
  priority?: JobPriority
  schedule_type: ScheduleType
  cron_expression?: string
  scheduled_at?: string
  timezone?: string
  estimated_duration_min?: number
  budget_cap_usd?: number
  model_override?: string
  notify_on_complete?: string
  notify_summary?: string
  config_json?: string | Record<string, unknown>
  max_retries?: number
}

export interface CostSummary {
  total: number
  byType: Record<string, number>
  byProject: Record<string, number>
}

export interface SchedulerStatus {
  running: boolean
  monthlySpend: number
  monthlyBudget: number
  jobCounts: {
    queued: number
    scheduled: number
    running: number
    failed: number
    paused: number
  }
}

// ─── Work Queue API ────────────────────────────────────────────────────────

export async function listJobs(params?: { status?: string; type?: string; projectId?: string; limit?: number; offset?: number }) {
  const query = new URLSearchParams()
  if (params?.status) query.set('status', params.status)
  if (params?.type) query.set('type', params.type)
  if (params?.projectId) query.set('projectId', params.projectId)
  if (params?.limit) query.set('limit', String(params.limit))
  if (params?.offset) query.set('offset', String(params.offset))
  const qs = query.toString()
  return fetchJson<{ jobs: WorkQueueJob[] }>(`/work-queue${qs ? `?${qs}` : ''}`)
}

export async function getUpcoming(start?: string, end?: string) {
  const query = new URLSearchParams()
  if (start) query.set('start', start)
  if (end) query.set('end', end)
  const qs = query.toString()
  return fetchJson<{ jobs: WorkQueueJob[] }>(`/work-queue/upcoming${qs ? `?${qs}` : ''}`)
}

export async function getRunningJobs() {
  return fetchJson<{ jobs: WorkQueueJob[] }>('/work-queue/running')
}

export async function getConflicts(at: string, duration: number) {
  return fetchJson<{ conflicts: WorkQueueJob[] }>(`/work-queue/conflicts?at=${encodeURIComponent(at)}&duration=${duration}`)
}

export async function getCostSummary(start: string, end: string) {
  return fetchJson<CostSummary>(`/work-queue/cost-summary?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`)
}

export async function createJob(data: CreateJobInput) {
  return fetchJson<{ job: WorkQueueJob }>('/work-queue', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function bulkCreateJobs(jobs: CreateJobInput[]) {
  return fetchJson<{ jobs: WorkQueueJob[] }>('/work-queue/bulk', {
    method: 'POST',
    body: JSON.stringify({ jobs }),
  })
}

export async function getJob(id: string) {
  return fetchJson<{ job: WorkQueueJob }>(`/work-queue/${id}`)
}

export async function updateJob(id: string, data: Partial<CreateJobInput>) {
  return fetchJson<{ job: WorkQueueJob }>(`/work-queue/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function pauseJob(id: string) {
  return fetchJson<{ job: WorkQueueJob }>(`/work-queue/${id}/pause`, { method: 'POST' })
}

export async function resumeJob(id: string) {
  return fetchJson<{ job: WorkQueueJob }>(`/work-queue/${id}/resume`, { method: 'POST' })
}

export async function runJobNow(id: string) {
  return fetchJson<{ ok: boolean }>(`/work-queue/${id}/run-now`, { method: 'POST' })
}

export async function stopJob(id: string) {
  return fetchJson<{ ok: boolean }>(`/work-queue/${id}/stop`, { method: 'POST' })
}

export async function deleteJob(id: string) {
  return fetchJson<{ ok: boolean }>(`/work-queue/${id}`, { method: 'DELETE' })
}

export async function getJobLogs(id: string) {
  return fetchJson<{ logs: JobRunLog[] }>(`/work-queue/${id}/logs`)
}

export interface JobMemory {
  exists: boolean
  content: string | null
  path: string
}

export async function getJobMemory(id: string) {
  return fetchJson<JobMemory>(`/work-queue/${id}/memory`)
}

// ─── 07d: Calendar overlays + history + bulk rerun ──────────────────────────

export interface MonthOverlayDay {
  failed_count: number
  cost_usd_total: number
}

export interface MonthOverlaysResponse {
  /** Keyed by YYYY-MM-DD in target timezone. */
  days: Record<string, MonthOverlayDay>
  daily_avg_usd: number
}

/** Per-day failure counts + cost totals for month-view overlays. */
export async function getMonthOverlays(year: number, month: number, tz?: string) {
  const params = new URLSearchParams({ year: String(year), month: String(month) })
  if (tz) params.set('tz', tz)
  return fetchJson<MonthOverlaysResponse>(`/work-queue/month-overlays?${params.toString()}`)
}

export interface HistoryRun {
  run_id: number
  job_id: string
  run_status: string
  started_at: string
  completed_at: string | null
  duration_sec: number | null
  actual_cost_usd: number
  model_used: string | null
  result_summary: string | null
  error: string | null
  title: string
  type: JobType
  project_id: string | null
  schedule_type: ScheduleType
}

export interface HistoryFilters {
  project_id?: string | string[]
  type?: string | string[]
  status?: string | string[]
  since?: string
  until?: string
  limit?: number
  offset?: number
}

export interface HistoryResponse {
  items: HistoryRun[]
  total: number
  limit: number
  offset: number
}

/** Paginated reverse-chrono history of past job runs. */
export async function getHistory(filters: HistoryFilters = {}) {
  const params = new URLSearchParams()
  const join = (v: string | string[] | undefined) => Array.isArray(v) ? v.join(',') : v
  if (filters.project_id) params.set('project_id', join(filters.project_id) ?? '')
  if (filters.type)       params.set('type',       join(filters.type) ?? '')
  if (filters.status)     params.set('status',     join(filters.status) ?? '')
  if (filters.since)      params.set('since', filters.since)
  if (filters.until)      params.set('until', filters.until)
  if (filters.limit != null)  params.set('limit',  String(filters.limit))
  if (filters.offset != null) params.set('offset', String(filters.offset))
  const qs = params.toString()
  return fetchJson<HistoryResponse>(`/work-queue/history${qs ? `?${qs}` : ''}`)
}

export interface RerunFailedResponse {
  rerun_count: number
  errors: Array<{ job_id: string; error: string }>
}

/** Re-fire every job that had a failed run today. */
export async function rerunFailedToday(tz?: string) {
  return fetchJson<RerunFailedResponse>('/work-queue/rerun-failed-today', {
    method: 'POST',
    body: JSON.stringify({ tz }),
  })
}

// ─── Scheduler API ─────────────────────────────────────────────────────────

export async function getSchedulerStatus() {
  return fetchJson<SchedulerStatus>('/scheduler/status')
}

export async function startScheduler() {
  return fetchJson<SchedulerStatus & { ok: boolean }>('/scheduler/start', { method: 'POST' })
}

export async function stopScheduler() {
  return fetchJson<SchedulerStatus & { ok: boolean }>('/scheduler/stop', { method: 'POST' })
}
