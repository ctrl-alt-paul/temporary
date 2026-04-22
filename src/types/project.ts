/**
 * Project Pipeline types — shared interfaces for dashboard, pipeline, file explorer,
 * stage settings, analytics, build engine, and import features.
 * @module types/project
 */

// ─── Build Engine ──────────────────────────────────────────────────────

export type BuildEngine = 'openclaw' | 'claude-code' | 'cursor' | 'auto'

export interface BuildEngineConfig {
  engine: BuildEngine
  default_model: string | null
}

export interface EngineModel {
  id: string
  label: string
  group?: string
}

export type EngineModelsMap = Record<string, EngineModel[]>

// ─── Dashboard ─────────────────────────────────────────────────────────

export interface DashboardStats {
  totalProjects: number
  activeProjects: number
  pendingApprovals: number
  pendingProposals: number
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

// ─── Pipeline ──────────────────────────────────────────────────────────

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
  build_engine: BuildEngine
  slug?: string
  github_repo?: string
  github_push_enabled?: boolean
  github_push_pending?: boolean
  /** Dex autonomy mode (Phase D — manual/supervised/autonomous/continuous) */
  dex_autonomy_mode?: string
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

// ─── File Explorer ─────────────────────────────────────────────────────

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

// ─── Stage Settings ────────────────────────────────────────────────────

export interface StageSetting {
  model_override: string | null
  approval_mode: 'manual' | 'auto' | 'force_manual'
  qa_bug_routing?: 'pause' | 'auto'
  wireframe_mode?: 'off' | 'manual' | 'auto'
  engine_override?: string | null
  model_engine_override?: string | null
  /** Per-stage minimum tier override (1-5). Phase 2 adds UI; column added in migration 073; read by tierResolverPhaseE. */
  min_tier_override?: number | null
}

export type StageSettingsMap = Record<string, StageSetting>

// ─── Execution Settings ────────────────────────────────────────────────

export interface ExecutionSettings {
  timeout_enabled: boolean
  timeout_minutes: number
  auto_retry_enabled: boolean
  auto_retry_max: number
}

// ─── Analytics ─────────────────────────────────────────────────────────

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
  first_pass_count?: number
}

export interface EngineAnalytics {
  engine: string
  task_count: number
  total_cost: number
  avg_cost: number
  avg_duration_s: number
  first_pass_count?: number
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

// ─── Dex Review ────────────────────────────────────────────────────────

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

// ─── Import ────────────────────────────────────────────────────────────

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

// ─── Manual Work ───────────────────────────────────────────────────────

export interface ManualCommit {
  hash: string
  subject: string
  author: string
  date: string
}
