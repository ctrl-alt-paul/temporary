/**
 * Project Chat frontend service — API calls for chat messages, canvas, prompt state, apply.
 * Type definitions live in @/types/projectChat and are re-exported for backward compatibility.
 * @module services/ProjectChatService
 */

import { fetchJson, API_BASE } from './apiClient'

// Re-export all types and constants for backward compatibility
export {
  CANVAS_SECTIONS, SECTION_LABELS, ACTIONABLE_SECTIONS,
} from '@/types/projectChat'
export type {
  ProjectChatSection, ProjectChatSession,
  CliOperationType, CliOperation,
  StreamTextEvent, StreamToolEvent, StreamDoneEvent, StreamErrorEvent, StreamEvent,
  ProjectChatMessage, ProjectCanvasItem, ProjectCanvasState, ProjectChatExtraction,
  TaskModifiedApplyEntry, ApplyResult, BriefVersion, AnalysisResult,
  ChatModelInfo, ReviewModelInfo, ResponseMode,
} from '@/types/projectChat'

import type {
  ProjectChatSection, ProjectChatSession,
  ProjectChatMessage, ProjectCanvasItem, ProjectCanvasState, ProjectChatExtraction,
  ApplyResult, BriefVersion, AnalysisResult, ChatModelInfo, ReviewModelInfo, StreamEvent,
  ResponseMode,
} from '@/types/projectChat'

// ─── API ────────────────────────────────────────────────────────────────────

/** Get messages + canvas + sessions for a project, optionally scoped to a session */
export async function getProjectChatData(projectId: string, sessionId?: string | null, sessionType?: string | null): Promise<{
  messages: ProjectChatMessage[]
  canvas: ProjectCanvasState
  sessions: ProjectChatSession[]
  activeSessionId: string | null
}> {
  const params = new URLSearchParams()
  if (sessionId) params.set('sessionId', sessionId)
  if (sessionType) params.set('sessionType', sessionType)
  const qs = params.toString() ? `?${params}` : ''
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

/** Get the chat model and project default model for a project */
export async function getChatModelInfo(projectId: string): Promise<ChatModelInfo> {
  return fetchJson(`/project-chat/${projectId}/chat-model`)
}

/** Resolve effective model for chat: chat_model only.
 * default_model is NOT used here — it's a project-wide OC Gateway fallback for
 * task runners, not Project Chat (which is CLI-only). Mixing them caused CLI
 * engines to receive unsupported model names and silently fall back to their
 * defaults (usually Sonnet).
 */
export function resolveEffectiveChatModel(info: ChatModelInfo | undefined): string | null {
  if (!info) return null
  return info.chat_model || null
}

/** Get the review model for a project */
export async function getReviewModelInfo(projectId: string): Promise<ReviewModelInfo> {
  return fetchJson(`/project-chat/${projectId}/review-model`)
}

/** Resolve effective model for review: review_model only (same rationale as chat). */
export function resolveEffectiveReviewModel(info: ReviewModelInfo | undefined): string | null {
  if (!info) return null
  return info.review_model || null
}

/** Set the review model preference for a project */
export async function setReviewModel(projectId: string, reviewModel: string | null): Promise<void> {
  await fetchJson(`/project-chat/${projectId}/review-model`, {
    method: 'PUT',
    body: JSON.stringify({ review_model: reviewModel }),
  })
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
export async function ensureSession(
  projectId: string,
  opts: { sessionType?: string; taskId?: string | null; title?: string | null; reviewType?: string | null } = {},
): Promise<ProjectChatSession> {
  const data = await fetchJson(`/project-chat/${projectId}/ensure-session`, {
    method: 'POST',
    body: JSON.stringify(opts),
  })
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

// ─── CLI Chat Streaming ──────────────────────────────────────────────────────

/** Send a message via Claude CLI and stream the response as SSE events */
export function streamChatMessage(
  projectId: string,
  message: string,
  options: {
    sessionId?: string | null
    model?: string | null
    engine?: string | null
    contextPrefix?: string | null
    responseMode?: ResponseMode
  },
  onEvent: (event: StreamEvent) => void,
): AbortController {
  const controller = new AbortController()

  const body = JSON.stringify({
    message,
    sessionId: options.sessionId || null,
    model: options.model || null,
    engine: options.engine || null,
    contextPrefix: options.contextPrefix || null,
    responseMode: options.responseMode || 'structured',
  })

  fetch(`${API_BASE}/project-chat/${projectId}/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: controller.signal,
  }).then(async (res) => {
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
      onEvent({ type: 'error', message: err.error || `HTTP ${res.status}` })
      return
    }

    const reader = res.body?.getReader()
    if (!reader) {
      onEvent({ type: 'error', message: 'No response body' })
      return
    }

    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          try {
            const event = JSON.parse(line.slice(6)) as StreamEvent
            onEvent(event)
          } catch { /* malformed SSE data */ }
        }
      }
    }
  }).catch((err) => {
    if (err.name !== 'AbortError') {
      onEvent({ type: 'error', message: err.message || 'Stream failed' })
    }
  })

  return controller
}

// ─── Context Refresh ─────────────────────────────────────────────────────────

/** Get full project context for manual "Sync project context" button */
export async function getSyncContext(projectId: string): Promise<string> {
  const data = await fetchJson(`/project-chat/${projectId}/sync-context`)
  return data.context
}

/** Get post-apply context to prepend to next message after canvas apply */
export async function getPostApplyContext(projectId: string): Promise<string> {
  const data = await fetchJson(`/project-chat/${projectId}/post-apply-context`)
  return data.context
}
