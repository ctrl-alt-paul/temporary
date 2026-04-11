/**
 * @module server/services/osTaskEvidenceCapture
 * Shared "capture full evidence + run definition-driven validation" helper
 * used by both the OC-gateway task runner and the CLI task runner.
 *
 * The two runners each have their own attempt/deliverable flow, but both
 * need the same post-attempt treatment:
 *   1. Re-fire the evidence normaliser so `os_artifacts` picks up
 *      final_message / file_manifest / validation_result rows that can
 *      only be produced once the deliverable (or its moral equivalent
 *      on the CLI side) is in the DB.
 *   2. Run the definition-driven validation executor so
 *      `os_validation_results` gets a row — the Workflows page Evidence
 *      tab queries through that table, so this is what lights up the UI.
 *
 * Every step is fire-and-forget: failures in one stage never fail the
 * underlying task or block the other stages.
 */
import { getDb } from '../db/sqlite.js'
import { recordOpenClawAttemptEvidence, recordCliAttemptEvidence } from './osEvidenceWriter.js'
import { executeValidation } from './osValidationExecutor.js'

/**
 * Refire the appropriate evidence writer, then run validation.
 *
 * @param {string} attemptId — task_run_attempts.id
 * @param {object} opts
 * @param {'openclaw'|'claude-code'|'cursor'} opts.engine
 * @param {string} [opts.taskId] — required for CLI so the transcript path
 *   can be resolved; resolved from the attempt row when not supplied
 * @param {number} [opts.attempt] — attempt number, CLI transcript lookup only
 */
export function captureTaskAttemptEvidence(attemptId, opts = {}) {
  if (!attemptId) return
  const { engine } = opts

  // Step 1 — refire the writer so the artifact set is complete.
  try {
    if (engine === 'claude-code' || engine === 'cursor') {
      const { taskId, attempt } = resolveCtx(attemptId, opts)
      recordCliAttemptEvidence(attemptId, { engine, taskId, attempt })
    } else {
      recordOpenClawAttemptEvidence(attemptId)
    }
  } catch (err) {
    console.warn(`[osTaskEvidenceCapture] writer refire failed for ${attemptId}: ${err?.message || err}`)
  }

  // Step 2 — run definition-driven validation. Scope the binding query
  // from the parent task row so the executor can pick the right
  // validation definition for (dept, task_type, stage, runtime_type).
  try {
    const scope = loadValidationScope(attemptId)
    if (!scope) return
    executeValidation(attemptId, {
      binding_query: {
        binding_type: 'task_execution',
        department_id: scope.department_id || undefined,
        task_type: scope.task_type || undefined,
        stage: scope.stage || undefined,
        runtime_type: scope.runtime_type || undefined,
        project_id: scope.project_id || undefined,
      },
    })
  } catch (err) {
    // NotFoundError is expected while bindings are still being seeded —
    // the task scope may genuinely not match any validation definition.
    if (err?.name !== 'NotFoundError') {
      console.warn(`[osTaskEvidenceCapture] executeValidation failed for ${attemptId}: ${err?.message || err}`)
    }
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

function loadValidationScope(attemptId) {
  const db = getDb()
  return db.prepare(`
    SELECT t.department_id, t.task_type, t.stage, t.project_id, p.runtime_type
    FROM task_run_attempts a
    JOIN tasks t ON t.id = a.task_id
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE a.id = ?
  `).get(attemptId) || null
}
