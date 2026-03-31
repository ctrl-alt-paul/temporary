/**
 * Project Chat frontend service — API calls for chat messages, canvas, prompt state, apply.
 * Follows the same pattern as IdeasService.ts.
 */

const API_BASE = '/api'

async function fetchJson(path: string, options?: RequestInit) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || `HTTP ${res.status}`)
  }
  return res.json()
}

// ─── Types ──────────────────────────────────────────────────────────────────

export type ProjectChatSection =
  | 'proposed_tasks' | 'task_changes' | 'removals'
  | 'brief_changes' | 'decisions' | 'questions'

export const CANVAS_SECTIONS: ProjectChatSection[] = [
  'proposed_tasks', 'task_changes', 'removals',
  'brief_changes', 'decisions', 'questions',
]

export const SECTION_LABELS: Record<ProjectChatSection, string> = {
  proposed_tasks: 'Proposed Tasks',
  task_changes: 'Task Changes',
  removals: 'Removals',
  brief_changes: 'Brief Changes',
  decisions: 'Decisions',
  questions: 'Questions',
}

// Sections that produce actionable changes on Apply
export const ACTIONABLE_SECTIONS: ProjectChatSection[] = [
  'proposed_tasks', 'task_changes', 'removals', 'brief_changes',
]

export interface ProjectChatSession {
  id: string
  project_id: string
  title: string | null
  summary: string | null
  status: 'active' | 'archived'
  model_used: string | null
  created_at: string
  updated_at: string
}

export interface ProjectChatMessage {
  id: string
  project_id: string
  session_id: string | null
  role: 'user' | 'assistant'
  content: string
  created_at: string
  meta_json: string | null
}

export interface ProjectCanvasItem {
  id: string
  project_id: string
  section: ProjectChatSection
  content: string
  sort_order: number
  source_message_id: string | null
  created_at: string
  updated_at: string
}

export interface ProjectCanvasState {
  sections: Record<ProjectChatSection, ProjectCanvasItem[]>
  actionableCount: number
  totalItems: number
}

export interface ProjectChatExtraction {
  section: ProjectChatSection
  action: 'add' | 'update' | 'remove'
  content: string
  sourceMessageId?: string | null
}

export interface ApplyResult {
  tasksCreated: Array<{ id: string; title: string; stage: string }>
  tasksModified: Array<{ content: string }>
  tasksRemoved: Array<{ id?: string; title?: string; content?: string; deleted?: boolean; reason?: string }>
  briefChanges: Array<{ content: string }>
  briefVersion?: { id: string; version: number }
  warnings: string[]
  stageRegressed: boolean
  newStage: string | null
}

export interface BriefVersion {
  id: string
  idea_id: string | null
  project_id: string | null
  version: number
  status: string
  content_json: string
  created_at: string
  approved_at: string | null
  approved_by: string | null
}

export interface AnalysisResult {
  result: string
  cached: boolean
  cost_usd: number | null
  timedOut: boolean
}

// ─── API ────────────────────────────────────────────────────────────────────

/** Get messages + canvas + sessions for a project, optionally scoped to a session */
export async function getProjectChatData(projectId: string, sessionId?: string | null): Promise<{
  messages: ProjectChatMessage[]
  canvas: ProjectCanvasState
  sessions: ProjectChatSession[]
  activeSessionId: string | null
}> {
  const qs = sessionId ? `?sessionId=${sessionId}` : ''
  return fetchJson(`/project-chat/${projectId}${qs}`)
}

/** Store a chat message (user or assistant), optionally tied to a session */
export async function addMessage(
  projectId: string,
  role: 'user' | 'assistant',
  content: string,
  meta?: unknown,
  sessionId?: string | null,
): Promise<ProjectChatMessage> {
  const data = await fetchJson(`/project-chat/${projectId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ role, content, meta, sessionId }),
  })
  return data.message
}

/** Get system prompt + canvas text for current project state */
export async function getPromptState(projectId: string): Promise<{
  systemPrompt: string
  canvasText: string
}> {
  return fetchJson(`/project-chat/${projectId}/prompt-state`)
}

/** Parse assistant response for extraction tags */
export async function parseExtractions(
  content: string,
  sourceMessageId?: string,
): Promise<{ displayText: string; extractions: ProjectChatExtraction[] }> {
  return fetchJson('/project-chat/parse-extractions', {
    method: 'POST',
    body: JSON.stringify({ content, sourceMessageId }),
  })
}

/** Add a canvas item */
export async function addCanvasItem(
  projectId: string,
  item: { section: ProjectChatSection; content: string; sourceMessageId?: string },
): Promise<ProjectCanvasItem> {
  const data = await fetchJson(`/project-chat/${projectId}/canvas`, {
    method: 'POST',
    body: JSON.stringify(item),
  })
  return data.item
}

/** Update a canvas item */
export async function updateCanvasItem(
  projectId: string,
  itemId: string,
  updates: Partial<ProjectCanvasItem>,
): Promise<ProjectCanvasItem> {
  const data = await fetchJson(`/project-chat/${projectId}/canvas/${itemId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
  return data.item
}

/** Delete a canvas item */
export async function deleteCanvasItem(projectId: string, itemId: string): Promise<void> {
  await fetchJson(`/project-chat/${projectId}/canvas/${itemId}`, { method: 'DELETE' })
}

/** Apply selected canvas items to create/update/remove tasks */
export async function applyCanvasItems(
  projectId: string,
  itemIds: string[],
): Promise<ApplyResult> {
  const data = await fetchJson(`/project-chat/${projectId}/apply`, {
    method: 'POST',
    body: JSON.stringify({ itemIds }),
  })
  return data.result
}

// ─── Brief Versioning ────────────────────────────────────────────────────────

/** Get all brief versions for a project (latest first) */
export async function getBriefVersions(projectId: string): Promise<BriefVersion[]> {
  const data = await fetchJson(`/project-chat/${projectId}/briefs`)
  return data.briefs
}

/** Create a brief version manually (e.g. v1.0 from code analysis) */
export async function createBriefVersion(
  projectId: string,
  contentJson: Record<string, unknown>,
  changesFromPrevious?: string,
): Promise<BriefVersion> {
  const data = await fetchJson(`/project-chat/${projectId}/briefs`, {
    method: 'POST',
    body: JSON.stringify({ contentJson, changesFromPrevious }),
  })
  return data.brief
}

// ─── Code Analysis ───────────────────────────────────────────────────────────

/** Trigger code analysis via Claude Code --mode plan (read-only) */
export async function triggerAnalysis(
  projectId: string,
  query: string,
  scope?: string | null,
): Promise<AnalysisResult> {
  return fetchJson(`/project-chat/${projectId}/analyse`, {
    method: 'POST',
    body: JSON.stringify({ query, scope }),
  })
}

// ─── Chat Model ──────────────────────────────────────────────────────────────

export interface ChatModelInfo {
  chat_model: string | null
  default_model: string | null
}

/** Get the chat model and project default model for a project */
export async function getChatModelInfo(projectId: string): Promise<ChatModelInfo> {
  return fetchJson(`/project-chat/${projectId}/chat-model`)
}

/** Resolve effective model: chat_model -> default_model -> null (gateway default) */
export function resolveEffectiveChatModel(info: ChatModelInfo | undefined): string | null {
  if (!info) return null
  return info.chat_model || info.default_model || null
}

/** Set the chat model preference for a project */
export async function setChatModel(projectId: string, chatModel: string | null): Promise<void> {
  await fetchJson(`/project-chat/${projectId}/chat-model`, {
    method: 'PUT',
    body: JSON.stringify({ chat_model: chatModel }),
  })
}

// ─── Sessions ─────────────────────────────────────────────────────────────────

/** List all sessions for a project (newest first) */
export async function listSessions(projectId: string): Promise<ProjectChatSession[]> {
  const data = await fetchJson(`/project-chat/${projectId}/sessions`)
  return data.sessions
}

/** Create a new session */
export async function createSession(projectId: string, title?: string): Promise<ProjectChatSession> {
  const data = await fetchJson(`/project-chat/${projectId}/sessions`, {
    method: 'POST',
    body: JSON.stringify({ title }),
  })
  return data.session
}

/** Update a session (title, summary, status) */
export async function updateSession(
  projectId: string,
  sessionId: string,
  updates: Partial<Pick<ProjectChatSession, 'title' | 'summary' | 'status'>>,
): Promise<ProjectChatSession> {
  const data = await fetchJson(`/project-chat/${projectId}/sessions/${sessionId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
  return data.session
}

/** Delete a session and all its messages permanently */
export async function deleteSession(projectId: string, sessionId: string): Promise<void> {
  await fetchJson(`/project-chat/${projectId}/sessions/${sessionId}`, { method: 'DELETE' })
}

/** Get read-only transcript for an archived session */
export async function getSessionHistory(
  projectId: string,
  sessionId: string,
): Promise<{ messages: ProjectChatMessage[]; session: ProjectChatSession }> {
  return fetchJson(`/project-chat/${projectId}/sessions/${sessionId}/messages`)
}

/** Ensure the project has an active session — creates one if needed */
export async function ensureSession(projectId: string): Promise<ProjectChatSession> {
  const data = await fetchJson(`/project-chat/${projectId}/ensure-session`, { method: 'POST' })
  return data.session
}

/** Clear the needs_assessment flag */
export async function clearNeedsAssessment(projectId: string): Promise<void> {
  await fetchJson(`/project-chat/${projectId}/clear-assessment`, { method: 'POST' })
}

// ─── Canvas Reorder ──────────────────────────────────────────────────────────

/** Batch update sort_order for drag-to-reorder */
export async function reorderCanvasItems(
  projectId: string,
  items: Array<{ id: string; sort_order: number }>,
): Promise<void> {
  for (const item of items) {
    await fetchJson(`/project-chat/${projectId}/canvas/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ sort_order: item.sort_order }),
    })
  }
}
