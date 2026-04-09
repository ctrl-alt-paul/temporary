/**
 * @module osNormalisers/scheduledJobNormaliser
 * Normalises a `job_run_log` row (with its parent `work_queue` job context)
 * into canonical attempt + artifacts.
 *
 * Artifact mapping:
 *   - cost_record — actual_cost_usd from the run log
 *   - stdout_log  — `db` artifact for result_summary, or `file` when caller
 *                   passes the captured stdout via `stdout_content`
 */
import { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'

export function normaliseScheduledJobRun(jobRunLog, opts = {}) {
  if (!jobRunLog?.id) throw new Error('scheduled job normaliser requires jobRunLog.id')

  const terminal = mapStatus(jobRunLog.status, jobRunLog.completed_at)
  const attempt = findOrCreateAttempt('scheduled_job', jobRunLog.id, {
    project_id: opts.project_id ?? null,
    engine_type: 'system',
    engine_name: opts.job_title ?? 'scheduled-job',
    model_used: jobRunLog.model_used ?? null,
    session_ref: jobRunLog.job_id ?? null,
    cost_usd: jobRunLog.actual_cost_usd ?? 0,
    summary: jobRunLog.result_summary ?? null,
    failure_reason: jobRunLog.error,
    finished_at: jobRunLog.completed_at,
  }, { terminate: terminal })

  const artifacts = []
  artifacts.push(findOrCreateArtifact(attempt.id, {
    artifact_type: 'cost_record',
    storage_type: 'db',
    content: JSON.stringify({
      cost_usd: jobRunLog.actual_cost_usd ?? 0,
      model_used: jobRunLog.model_used ?? null,
      duration_sec: jobRunLog.duration_sec ?? null,
    }),
    mime_type: 'application/json',
  }).artifact)

  if (opts.stdout_content) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'stdout_log',
      storage_type: 'file',
      content: opts.stdout_content,
      mime_type: 'text/plain',
    }).artifact)
  } else if (jobRunLog.result_summary) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'stdout_log',
      storage_type: 'db',
      content: jobRunLog.result_summary,
    }).artifact)
  }

  return { attempt, artifacts }
}

function mapStatus(status, completedAt) {
  switch (status) {
    case 'completed':
    case 'success':  return 'completed'
    case 'failed':
    case 'error':    return 'failed'
    case 'cancelled':
    case 'canceled': return 'cancelled'
    case 'running':  return null
    default:         return completedAt ? 'completed' : null
  }
}
