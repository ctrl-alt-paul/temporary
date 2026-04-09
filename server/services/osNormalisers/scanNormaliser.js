/**
 * @module osNormalisers/scanNormaliser
 * Normalises scan/discovery evidence into canonical attempts + artifacts.
 *
 * Three legacy sources feed this normaliser (the caller picks which):
 *   - `scan_runs` rows → source_type='scan'
 *   - `validation_reports` rows → source_type='validation_run'
 *   - `proposals` rows → source_type='validation_run' (proposal_id-keyed)
 *
 * Artifact mapping:
 *   - search_results — `db` artifact for scan results JSON
 *   - cost_record    — always present
 *   - validation_result — `db` artifact carrying report_json / proposal evidence_json
 */
import { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'

export function normaliseScanRun(legacy) {
  if (!legacy?.id) throw new Error('scan normaliser requires legacy.id')
  const terminal = mapStatus(legacy.status, legacy.finished_at)
  const attempt = findOrCreateAttempt('scan', legacy.id, {
    project_id: legacy.project_id ?? null,
    engine_type: 'system',
    engine_name: legacy.profile_name ?? 'scan',
    model_used: legacy.model_used,
    session_ref: legacy.profile_id ?? null,
    cost_usd: legacy.cost_usd ?? 0,
    summary: legacy.summary ?? null,
    failure_reason: legacy.error,
    finished_at: legacy.finished_at,
  }, { terminate: terminal })

  const artifacts = []
  artifacts.push(findOrCreateArtifact(attempt.id, {
    artifact_type: 'cost_record',
    storage_type: 'db',
    content: JSON.stringify({ cost_usd: legacy.cost_usd ?? 0, model_used: legacy.model_used ?? null }),
    mime_type: 'application/json',
  }).artifact)

  if (legacy.results_json) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'search_results',
      storage_type: 'db',
      content: legacy.results_json,
      mime_type: 'application/json',
    }).artifact)
  }

  return { attempt, artifacts }
}

export function normaliseValidationReport(legacy) {
  if (!legacy?.id) throw new Error('scan normaliser requires legacy.id')
  const terminal = mapStatus(legacy.status, legacy.finished_at)
  const attempt = findOrCreateAttempt('validation_run', legacy.id, {
    project_id: legacy.project_id ?? null,
    engine_type: 'system',
    engine_name: 'market-validation',
    model_used: legacy.model_used,
    cost_usd: legacy.cost_usd ?? 0,
    summary: legacy.summary ?? null,
    failure_reason: legacy.error,
    finished_at: legacy.finished_at,
  }, { terminate: terminal })

  const artifacts = []
  if (legacy.report_json) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'validation_result',
      storage_type: 'db',
      content: legacy.report_json,
      mime_type: 'application/json',
    }).artifact)
  }
  if (legacy.cost_usd != null) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'cost_record',
      storage_type: 'db',
      content: JSON.stringify({ cost_usd: legacy.cost_usd, model_used: legacy.model_used ?? null }),
      mime_type: 'application/json',
    }).artifact)
  }
  return { attempt, artifacts }
}

export function normaliseProposal(legacy) {
  if (!legacy?.id) throw new Error('scan normaliser requires legacy.id')
  const terminal = mapStatus(legacy.status === 'pending' ? 'running' : 'completed', legacy.updated_at)
  const attempt = findOrCreateAttempt('validation_run', `proposal:${legacy.id}`, {
    project_id: legacy.project_id ?? null,
    engine_type: 'system',
    engine_name: 'proposal-validation',
    model_used: legacy.model_used,
    summary: legacy.title ?? null,
    finished_at: legacy.updated_at,
  }, { terminate: terminal })

  const artifacts = []
  if (legacy.evidence_json) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'validation_result',
      storage_type: 'db',
      content: legacy.evidence_json,
      mime_type: 'application/json',
    }).artifact)
  }
  return { attempt, artifacts }
}

function mapStatus(status, finishedAt) {
  switch (status) {
    case 'completed':
    case 'success':  return 'completed'
    case 'failed':
    case 'error':    return 'failed'
    case 'cancelled':
    case 'canceled': return 'cancelled'
    case 'running':  return null
    default:         return finishedAt ? 'completed' : null
  }
}
