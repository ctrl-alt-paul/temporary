/**
 * @module server/services/osTaskEvidenceCapture
 * Shared post-attempt evidence refire helper used by both the OC-gateway
 * task runner and the CLI task runner.
 *
 * Re-fires the evidence normaliser so `os_artifacts` picks up artifact
 * types (final_message, file_manifest, validation_result) that can only
 * be produced once the deliverable is in the DB.
 *
 * Fire-and-forget: failures never block the underlying task.
 */
import { getDb } from '../db/sqlite.js'
import { recordOpenClawAttemptEvidence, recordCliAttemptEvidence } from './osEvidenceWriter.js'

/**
 * Refire the appropriate evidence writer so the os_artifacts set is
 * complete. Must be called AFTER captureDeliverable / createDeliverable
 * so the enrichment query finds the deliverable row.
 *
 * @param {string} taskRunAttemptId — task_run_attempts.id
 * @param {object} opts
 * @param {'openclaw'|'claude-code'|'cursor'} opts.engine
 * @param {string} [opts.taskId]
 * @param {number} [opts.attempt]
 */
export function captureTaskAttemptEvidence(taskRunAttemptId, opts = {}) {
  if (!taskRunAttemptId) return
  const { engine } = opts

  try {
    if (engine === 'claude-code' || engine === 'cursor') {
      const { taskId, attempt } = resolveCtx(taskRunAttemptId, opts)
      recordCliAttemptEvidence(taskRunAttemptId, { engine, taskId, attempt })
    } else {
      recordOpenClawAttemptEvidence(taskRunAttemptId)
    }
  } catch (err) {
    console.warn(`[osTaskEvidenceCapture] writer refire failed for ${taskRunAttemptId}: ${err?.message || err}`)
  }
}

function resolveCtx(attemptId, opts) {
  if (opts.taskId != null && opts.attempt != null) {
    return { taskId: opts.taskId, attempt: opts.attempt }
  }
  const db = getDb()
  const row = db.prepare('SELECT task_id, attempt FROM task_run_attempts WHERE id = ?').get(attemptId)
  return {
    taskId: opts.taskId ?? row?.task_id ?? null,
    attempt: opts.attempt ?? row?.attempt ?? 1,
  }
}
