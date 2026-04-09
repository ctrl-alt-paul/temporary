/**
 * @module osNormalisers/openclawNormaliser
 * Normalises a legacy `task_run_attempts` row whose session_key uses the
 * `oc:` prefix into a canonical OS attempt + artifacts.
 *
 * Evidence model for OpenClaw runs (per 01-system-inventory.md):
 *   - cost_record   — always present (cost_usd from the legacy row)
 *   - session_transcript — stored as a `ref` pointer to the OC session key.
 *     The gateway holds the actual transcript; we never copy it.
 *   - final_message — `db` artifact carrying result_text
 *   - file_manifest — `db` artifact carrying files_json
 *   - validation_result — `db` artifact carrying validation_json
 */
import { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'

/**
 * @param {object} legacy a row shaped like task_run_attempts
 * @param {string} legacy.id
 * @param {string} legacy.task_id
 * @param {string} [legacy.project_id]
 * @param {string} [legacy.department_id]
 * @param {string} [legacy.stage]
 * @param {string} [legacy.session_key] should start with `oc:`
 * @param {string} [legacy.status]
 * @param {string} [legacy.started_at]
 * @param {string} [legacy.finished_at]
 * @param {number} [legacy.cost_usd]
 * @param {string} [legacy.model_used]
 * @param {string} [legacy.result_text]
 * @param {string} [legacy.files_json]      JSON string
 * @param {string} [legacy.validation_json] JSON string
 * @param {string} [legacy.failure_reason]
 */
export function normaliseOpenClawAttempt(legacy) {
  if (!legacy?.id) throw new Error('openclaw normaliser requires legacy.id')
  if (legacy.session_key && !legacy.session_key.startsWith('oc:')) {
    throw new Error(`openclaw normaliser called with non-oc session_key: ${legacy.session_key}`)
  }

  const terminal = mapTerminalStatus(legacy)
  const attempt = findOrCreateAttempt('task', legacy.id, {
    project_id: legacy.project_id,
    department_id: legacy.department_id,
    stage: legacy.stage,
    engine_type: 'openclaw',
    engine_name: legacy.engine_name ?? 'openclaw',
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

  if (legacy.session_key) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'session_transcript',
      storage_type: 'ref',
      path_or_ref: legacy.session_key,
      metadata: { engine: 'openclaw', source: 'gateway-history' },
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
    case 'done':       return 'completed'
    case 'failed':
    case 'error':      return 'failed'
    case 'cancelled':
    case 'canceled':   return 'cancelled'
    case 'partial':    return 'partial'
    case 'running':    return null
    default:           return legacy.finished_at ? 'completed' : null
  }
}
