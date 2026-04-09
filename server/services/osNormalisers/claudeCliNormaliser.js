/**
 * @module osNormalisers/claudeCliNormaliser
 * Normalises a legacy `task_run_attempts` row whose session_key uses the
 * `cli:claude-code:` prefix into canonical OS evidence.
 *
 * Evidence model for Claude CLI runs:
 *   - cost_record   — always present
 *   - jsonl_log     — `file` artifact copied from server/data/cli-logs/{sessionId}.jsonl
 *                     when caller passes the on-disk content via `transcript_content`
 *                     (or `ref` pointer when only the file path is known)
 *   - session_transcript — `ref` to the session_key
 *   - final_message — `db` artifact carrying result_text
 *   - file_manifest / validation_result — when present on the legacy row
 *
 * Caller is expected to fetch the JSONL file off disk and pass it via
 * `transcript_content` so this module remains pure (no fs / no hardcoded
 * paths).
 */
import { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'

const PREFIX = 'cli:claude-code:'

export function normaliseClaudeCliAttempt(legacy, opts = {}) {
  if (!legacy?.id) throw new Error('claude-cli normaliser requires legacy.id')
  if (legacy.session_key && !legacy.session_key.startsWith(PREFIX)) {
    throw new Error(`claude-cli normaliser called with non-cli session_key: ${legacy.session_key}`)
  }

  const terminal = mapTerminalStatus(legacy)
  const attempt = findOrCreateAttempt('task', legacy.id, {
    project_id: legacy.project_id,
    department_id: legacy.department_id,
    stage: legacy.stage,
    engine_type: 'claude-cli',
    engine_name: legacy.engine_name ?? 'claude-code',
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
    content: JSON.stringify({ cost_usd: legacy.cost_usd ?? 0, model_used: legacy.model_used ?? null }),
    mime_type: 'application/json',
  }).artifact)

  // JSONL transcript: prefer file storage when content is provided by the
  // caller, otherwise fall back to a ref pointer to the on-disk path.
  if (opts.transcript_content) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'jsonl_log',
      storage_type: 'file',
      content: opts.transcript_content,
      mime_type: 'application/x-ndjson',
      metadata: { engine: 'claude-cli', source: opts.transcript_path ?? null },
    }).artifact)
  } else if (opts.transcript_path) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'jsonl_log',
      storage_type: 'ref',
      path_or_ref: opts.transcript_path,
      metadata: { engine: 'claude-cli', source: 'cli-logs' },
    }).artifact)
  }

  if (legacy.session_key) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'session_transcript',
      storage_type: 'ref',
      path_or_ref: legacy.session_key,
      metadata: { engine: 'claude-cli' },
    }).artifact)
  }

  if (legacy.result_text) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'final_message',
      storage_type: 'db',
      content: legacy.result_text,
    }).artifact)
  }

  if (legacy.files_json) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'file_manifest',
      storage_type: 'db',
      content: legacy.files_json,
      mime_type: 'application/json',
    }).artifact)
  }

  if (legacy.validation_json) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'validation_result',
      storage_type: 'db',
      content: legacy.validation_json,
      mime_type: 'application/json',
    }).artifact)
  }

  return { attempt, artifacts }
}

function mapTerminalStatus(legacy) {
  if (!legacy.finished_at && !legacy.status) return null
  switch (legacy.status) {
    case 'success':
    case 'completed':
    case 'done':     return 'completed'
    case 'failed':
    case 'error':    return 'failed'
    case 'cancelled':
    case 'canceled': return 'cancelled'
    case 'partial':  return 'partial'
    case 'running':  return null
    default:         return legacy.finished_at ? 'completed' : null
  }
}
