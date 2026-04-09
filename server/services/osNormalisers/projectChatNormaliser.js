/**
 * @module osNormalisers/projectChatNormaliser
 * Normalises a project chat session into a canonical attempt + artifacts.
 *
 * Source rows: `project_chat_sessions` + `project_chat_messages` (+ optional
 * `project_chat_canvas` items containing parsed ps:extract output).
 *
 * Caller is expected to pass the session row plus an array of messages
 * (and optionally an array of canvas items) so the normaliser stays pure.
 *
 * Artifact mapping:
 *   - session_transcript — `db` artifact serialising the message thread
 *     (small chats live happily in DB; large transcripts callers can swap
 *     to file storage)
 *   - parser_output — one `db` artifact per ps:extract canvas item, or
 *     a single aggregate when many items are present
 */
import { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'

export function normaliseProjectChatSession(session, messages = [], canvasItems = []) {
  if (!session?.id) throw new Error('project chat normaliser requires session.id')

  const attempt = findOrCreateAttempt('project_chat', session.id, {
    project_id: session.project_id ?? null,
    engine_type: 'claude-cli',
    engine_name: 'project-chat',
    model_used: session.model_used ?? null,
    session_ref: session.cli_session_id ? `cli:claude-code:${session.cli_session_id}` : null,
    cost_usd: session.cost_usd ?? 0,
    summary: session.title ?? null,
    finished_at: session.archived_at,
  }, { terminate: session.archived_at ? 'completed' : null })

  const artifacts = []
  if (messages.length > 0) {
    const transcript = serialiseMessages(messages)
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'session_transcript',
      storage_type: 'db',
      content: transcript,
      mime_type: 'application/json',
      metadata: { message_count: messages.length },
    }).artifact)
  }

  if (canvasItems.length > 0) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'parser_output',
      storage_type: 'db',
      content: JSON.stringify(canvasItems.map(serialiseCanvasItem), null, 2),
      mime_type: 'application/json',
      metadata: { source: 'ps:extract', item_count: canvasItems.length },
    }).artifact)
  }

  return { attempt, artifacts }
}

function serialiseMessages(messages) {
  return JSON.stringify(
    messages.map(m => ({
      id: m.id,
      role: m.role,
      content: m.content,
      created_at: m.created_at,
    })),
    null,
    2
  )
}

function serialiseCanvasItem(item) {
  return {
    id: item.id,
    section: item.section,
    action: item.action,
    content: item.content,
    applied_at: item.applied_at ?? null,
  }
}
