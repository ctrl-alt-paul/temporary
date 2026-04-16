/** Types for Dex HQ — sessions, messages, heartbeat, settings, approvals, activity. */

// ─── Sessions ────────────────────────────────────────────────────────────────

export type DexSessionType = 'global' | 'project' | 'adhoc' | 'system'
export type DexMessageRole = 'ceo' | 'dex' | 'system'
export type DexAutonomyMode = 'manual' | 'supervised' | 'autonomous' | 'continuous'

export interface DexSession {
  id: string
  type: DexSessionType
  project_id: string | null
  title: string | null
  summary: string | null
  engine: string | null
  model: string | null
  cli_session_id: string | null
  archived: number
  started_at: string
  ended_at: string | null
  last_active_at: string | null
  token_in: number
  token_out: number
  cost_usd: number
  /** Computed by backend — messages since last_active_at where role != 'ceo' */
  unread?: number
}

export interface DexMessage {
  id: string
  session_id: string
  role: DexMessageRole
  body: string
  plan_json: string | null
  operation_json: string | null
  meta_json: string | null
  created_at: string
}

export interface DexPlan {
  title: string
  description: string
  steps: DexPlanStep[]
  status: 'pending' | 'approved' | 'rejected' | 'partial'
  created_at: string
}

export interface DexPlanStep {
  tool: string
  input: Record<string, unknown>
  description: string
  status: 'pending' | 'executed' | 'failed' | 'skipped'
}

// ─── Heartbeat ───────────────────────────────────────────────────────────────

export type DexStatus = 'watching' | 'sleeping' | 'stopped' | 'starting'

export interface HeartbeatState {
  last_check: string | null
  running_jobs: number
  pending_approvals: number
  failures_today: number
  active_projects: number
  active_monitors: number
  status: DexStatus
}

// ─── Settings ────────────────────────────────────────────────────────────────

export interface DexSettingSchema {
  type: string
  enum?: string[]
  min?: number
  max?: number
}

export interface DexSetting {
  key: string
  value: unknown
  updated_at: string
  schema: DexSettingSchema | null
}

// ─── Approvals ───────────────────────────────────────────────────────────────

export interface DexApproval {
  id: string
  actor: string
  target_tool: string
  target_input: Record<string, unknown>
  project_id: string | null
  session_id: string | null
  parent_action_id: string | null
  reason: string
  severity: string
  status: 'pending' | 'approved' | 'rejected' | 'deferred' | 'expired'
  created_at: string
  resolved_at: string | null
  resolved_by: string | null
  deferred_count: number
}

// ─── Activity ────────────────────────────────────────────────────────────────

export interface DexActivityItem {
  id: string
  timestamp: string
  actor: string
  tool_name: string
  entity_type: string
  entity_id: string | null
  project_id: string | null
  severity: string
  input_json: string | null
  output_json: string | null
  ok: boolean
  error: string | null
  compensating_action: string | null
  reverted_at: string | null
  reverted_by_action_id: string | null
}

// ─── Agent Config ────────────────────────────────────────────────────────────

export interface AgentTierEntry {
  tier: 1 | 2 | 3
  engine: string
  model: string | null
}

export interface AgentConfig {
  agent_key: string
  enabled: boolean
  max_parallel_sessions: number
  tiers: AgentTierEntry[]
  task_type_caps: Record<string, number>
  updated_at: string
}
