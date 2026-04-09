/**
 * @module osNormalisers/cursorNormaliser
 * Normalises a legacy `task_run_attempts` row whose session_key uses the
 * `cli:cursor:` prefix into canonical OS evidence.
 *
 * KNOWN GAPS (per docs/validation_playbooks_prompts_os/01-system-inventory.md):
 *   - Cursor does NOT provide structured transcript parity. There is no
 *     gateway history and no JSONL log. The only reliable evidence is the
 *     final agent output and the cost record.
 *   - We deliberately do NOT emit `session_transcript` or `jsonl_log`
 *     artifacts for Cursor runs. Tests assert their absence so a future
 *     change that silently adds them is caught.
 *
 * Each Cursor attempt carries a `metadata.gaps` annotation listing the
 * artifacts that are intentionally missing, so downstream tooling can
 * surface "evidence incomplete" rather than treating Cursor runs as
 * fully-evidenced.
 */
import { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'

const PREFIX = 'cli:cursor:'

/** Artifact types that Cursor cannot provide. Stored on metadata for clarity. */
export const CURSOR_KNOWN_GAPS = ['session_transcript', 'jsonl_log']

export function normaliseCursorAttempt(legacy) {
  if (!legacy?.id) throw new Error('cursor normaliser requires legacy.id')
  if (legacy.session_key && !legacy.session_key.startsWith(PREFIX)) {
    throw new Error(`cursor normaliser called with non-cursor session_key: ${legacy.session_key}`)
  }

  const terminal = mapTerminalStatus(legacy)
  const attempt = findOrCreateAttempt('task', legacy.id, {
    project_id: legacy.project_id,
    department_id: legacy.department_id,
    stage: legacy.stage,
    engine_type: 'cursor',
    engine_name: legacy.engine_name ?? 'cursor',
    model_used: legacy.model_used,
    session_ref: legacy.session_key,
    cost_usd: legacy.cost_usd ?? 0,
    summary: legacy.summary ?? null,
    failure_reason: legacy.failure_reason,
    finished_at: legacy.finished_at,
  }, { terminate: terminal })

  const artifacts = []

  artifacts.push(findOrCreateArtifact(attempt.id, {
    artifact_type: 'cost_record',
    storage_type: 'db',
    content: JSON.stringify({
      cost_usd: legacy.cost_usd ?? 0,
      model_used: legacy.model_used ?? null,
    }),
    mime_type: 'application/json',
    metadata: { engine: 'cursor', gaps: CURSOR_KNOWN_GAPS },
  }).artifact)

  if (legacy.result_text) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'final_message',
      storage_type: 'db',
      content: legacy.result_text,
      metadata: {
        engine: 'cursor',
        gaps: CURSOR_KNOWN_GAPS,
        notice: 'Cursor does not expose structured transcripts; final_message is the canonical evidence body.',
      },
    }).artifact)
  }

  return { attempt, artifacts, gaps: CURSOR_KNOWN_GAPS }
}

function mapTerminalStatus(legacy) {
  if (!legacy.finished_at && !legacy.status) return null
  switch (legacy.status) {
    case 'success':
    case 'completed': return 'completed'
    case 'failed':
    case 'error':     return 'failed'
    case 'cancelled':
    case 'canceled':  return 'cancelled'
    case 'partial':   return 'partial'
    case 'running':   return null
    default:          return legacy.finished_at ? 'completed' : null
  }
}
