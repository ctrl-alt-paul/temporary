/**
 * Dex HQ service — typed API wrappers for heartbeat, sessions, messages,
 * approvals, activity, and chat streaming. Used by Dex HQ hooks and components.
 */
import { fetchJson } from '@/services/apiClient'
import type {
  HeartbeatState, DexSession, DexMessage, DexApproval,
  DexActivityItem, AgentConfig,
} from '@/types/dex'

// ─── Heartbeat ───────────────────────────────────────────────────────────────

/** Fetch current heartbeat state (polled at 5s intervals). */
export async function getHeartbeat(): Promise<HeartbeatState> {
  return fetchJson<HeartbeatState>('/dex/heartbeat')
}

/** Put Dex to sleep for the given duration. */
export async function sleepDex(durationMinutes: number): Promise<void> {
  await fetchJson('/dex/sleep', {
    method: 'POST',
    body: JSON.stringify({ duration_minutes: durationMinutes }),
  })
}

/** Wake Dex from sleep. */
export async function wakeDex(): Promise<void> {
  await fetchJson('/dex/wake', { method: 'POST' })
}

/** Emergency stop — kills all running work. */
export async function stopDex(mode: 'graceful' | 'hard'): Promise<{ ok: boolean; actionId: string }> {
  return fetchJson('/dex/invoke', {
    method: 'POST',
    body: JSON.stringify({
      tool: 'dex_stop',
      input: { mode },
      ctx: { actor: 'ceo' },
    }),
  })
}

/** Resume Dex from stopped state. */
export async function resumeDex(): Promise<void> {
  await fetchJson('/dex/resume', { method: 'POST' })
}

// ─── Sessions ────────────────────────────────────────────────────────────────

/** List non-archived, non-system sessions with unread counts. */
export async function listSessions(filters?: {
  project_id?: string
  type?: string
  include_archived?: boolean
}): Promise<{ sessions: DexSession[] }> {
  const qs = new URLSearchParams()
  if (filters?.project_id) qs.set('project_id', filters.project_id)
  if (filters?.type) qs.set('type', filters.type)
  if (filters?.include_archived) qs.set('include_archived', 'true')
  const query = qs.toString()
  return fetchJson(`/dex/sessions${query ? '?' + query : ''}`)
}

/** Ensure global session exists. */
export async function ensureGlobalSession(): Promise<{ session: DexSession }> {
  return fetchJson('/dex/sessions/ensure-global', { method: 'POST' })
}

/** Ensure per-project session exists. */
export async function ensureProjectSession(projectId: string, title?: string): Promise<{ session: DexSession }> {
  return fetchJson('/dex/sessions/ensure-project', {
    method: 'POST',
    body: JSON.stringify({ project_id: projectId, title }),
  })
}

/** Create a new session for a project (allows multiple per project). */
export async function createProjectSession(projectId: string): Promise<{ session: DexSession }> {
  return fetchJson('/dex/sessions/new-project', {
    method: 'POST',
    body: JSON.stringify({ project_id: projectId }),
  })
}

/** Create a new session. */
export async function createSession(opts: {
  type: string
  project_id?: string
  title?: string
  engine?: string
  model?: string
}): Promise<{ session: DexSession }> {
  return fetchJson('/dex/sessions', {
    method: 'POST',
    body: JSON.stringify(opts),
  })
}

/** Update a session. */
export async function updateSession(id: string, patch: Partial<{
  title: string
  archived: number
  engine: string
  model: string
  cli_session_id: string
  summary: string
  last_active_at: string
}>): Promise<{ session: DexSession }> {
  return fetchJson(`/dex/sessions/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

/** Delete an ad-hoc session. */
export async function deleteSession(id: string): Promise<void> {
  await fetchJson(`/dex/sessions/${id}`, { method: 'DELETE' })
}

// ─── Messages ────────────────────────────────────────────────────────────────

/** List messages for a session. */
export async function listMessages(sessionId: string, opts?: {
  limit?: number
  offset?: number
  has_plan?: boolean
}): Promise<{ messages: DexMessage[] }> {
  const qs = new URLSearchParams()
  if (opts?.limit) qs.set('limit', String(opts.limit))
  if (opts?.offset) qs.set('offset', String(opts.offset))
  if (opts?.has_plan) qs.set('has_plan', 'true')
  const query = qs.toString()
  return fetchJson(`/dex/sessions/${sessionId}/messages${query ? '?' + query : ''}`)
}

/** Add a message to a session. */
export async function addMessage(sessionId: string, msg: {
  role: string
  body: string
  plan_json?: string
  meta_json?: string
}): Promise<{ message: DexMessage }> {
  return fetchJson(`/dex/sessions/${sessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify(msg),
  })
}

// ─── Approvals ───────────────────────────────────────────────────────────────

/** List pending approvals. */
export async function listApprovals(status = 'pending'): Promise<{ approvals: DexApproval[] }> {
  return fetchJson(`/dex/approvals?status=${status}`)
}

/** Approve an approval. */
export async function approveApproval(id: string): Promise<{ ok: boolean }> {
  return fetchJson(`/dex/approvals/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ actor: 'ceo' }),
  })
}

/** Reject an approval. */
export async function rejectApproval(id: string): Promise<{ ok: boolean }> {
  return fetchJson(`/dex/approvals/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ actor: 'ceo' }),
  })
}

/** Defer an approval. */
export async function deferApproval(id: string, hours: number): Promise<{ approval: DexApproval }> {
  return fetchJson(`/dex/approvals/${id}/defer`, {
    method: 'POST',
    body: JSON.stringify({ hours }),
  })
}

// ─── Activity ────────────────────────────────────────────────────────────────

/** Fetch activity feed. */
export async function getActivity(filters?: {
  project_id?: string
  agent?: string
  status?: string
  since?: string
  limit?: number
  offset?: number
}): Promise<{ activity: DexActivityItem[] }> {
  const qs = new URLSearchParams()
  if (filters?.project_id) qs.set('project_id', filters.project_id)
  if (filters?.agent) qs.set('agent', filters.agent)
  if (filters?.status) qs.set('status', filters.status)
  if (filters?.since) qs.set('since', filters.since)
  if (filters?.limit) qs.set('limit', String(filters.limit))
  if (filters?.offset) qs.set('offset', String(filters.offset))
  const query = qs.toString()
  return fetchJson(`/dex/read/activity${query ? '?' + query : ''}`)
}

/** Fetch ledger (decision history). */
export async function getLedger(filters?: {
  actor?: string
  limit?: number
  offset?: number
}): Promise<{ rows: DexActivityItem[] }> {
  const qs = new URLSearchParams()
  if (filters?.actor) qs.set('actor', filters.actor)
  if (filters?.limit) qs.set('limit', String(filters.limit))
  if (filters?.offset) qs.set('offset', String(filters.offset))
  const query = qs.toString()
  return fetchJson(`/dex/read/ledger${query ? '?' + query : ''}`)
}

// ─── Agents ──────────────────────────────────────────────────────────────────

/** List all agent configs. */
export async function listAgents(): Promise<{ agents: AgentConfig[] }> {
  return fetchJson('/dex/agents')
}

/** Update an agent config. */
export async function updateAgent(key: string, patch: Partial<AgentConfig>): Promise<{ agent: AgentConfig }> {
  return fetchJson(`/dex/agents/${key}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

// ─── Toolbelt (generic invoke) ───────────────────────────────────────────────

/** Invoke a Dex toolbelt tool. */
export async function invokeTool(tool: string, input: Record<string, unknown>, ctx?: {
  actor?: string
  projectId?: string
}): Promise<{ ok: boolean; actionId?: string; output?: unknown; error?: string }> {
  return fetchJson('/dex/invoke', {
    method: 'POST',
    body: JSON.stringify({
      tool,
      input,
      ctx: { actor: ctx?.actor || 'ceo', project_id: ctx?.projectId },
    }),
  })
}
