/**
 * @module attemptLifecycle
 * Shared attempt-row lifecycle helpers. Both taskRunnerService and cliTaskRunner
 * write to `task_run_attempts`; before Phase E they each had their own copy of
 * recordAttemptStart — this module dedupes that path and adds the Phase E
 * decision-record writer seam.
 *
 * Callers should use:
 *   - recordAttemptStart — when an attempt begins
 *   - recordAttemptEnd — when an attempt ends (OC-gateway path)
 *   - writeDecisionRecord — to persist the §01 §4.2 DecisionDraft
 *
 * The CLI path writes its completion stats through raw SQL because it also
 * tracks result_text / transcript_summary in the same update; those writes are
 * intentionally kept local to cliTaskRunner for now.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §4
 */
import { randomUUID } from 'node:crypto'
import * as attemptRepo from '../repos/attemptRepo.js'
import { calculateCost } from './orchestratorService.js'
import { recordOpenClawAttemptEvidence } from './osEvidenceWriter.js'

/**
 * Insert a running attempt row.
 * @param {string} taskId
 * @param {number} attempt       1-based attempt number
 * @param {string} sessionKey    gateway session or CLI session ID
 * @param {string|null} model    model that will drive this attempt
 * @returns {string} attemptId
 */
export function recordAttemptStart(taskId, attempt, sessionKey, model) {
  const id = randomUUID()
  attemptRepo.create({
    id,
    task_id: taskId,
    attempt,
    session_key: sessionKey,
    model_used: model,
    status: 'running',
  })
  consumePendingDecision(taskId, id)
  return id
}

/**
 * Finalise an attempt with token/cost stats. Writes the skeleton OC evidence
 * row — artifact enrichment (final_message, file_manifest, validation_result)
 * happens later via captureTaskAttemptEvidence once a deliverable exists.
 *
 * @param {string} attemptId
 * @param {{prompt_tokens:number, completion_tokens:number}} usage
 * @param {string|null} model
 * @param {'completed'|'failed'|'aborted'} [status]
 */
export function recordAttemptEnd(attemptId, usage, model, status = 'completed') {
  const cost = calculateCost(model, usage.prompt_tokens, usage.completion_tokens)
  attemptRepo.updateCompletion(attemptId, {
    tokens_input: usage.prompt_tokens,
    tokens_output: usage.completion_tokens,
    cost_usd: cost,
    status,
  })
  recordOpenClawAttemptEvidence(attemptId)

  // Phase E §11 §2 + §3 — project cost rollup + drift detection. Non-fatal:
  // attribution failure must never break the attempt completion flow.
  if (status === 'completed' || status === 'succeeded') {
    import('./dex/costAttributionService.js')
      .then(m => {
        try {
          const row = attemptRepo.findById?.(attemptId)
          const taskId = row?.task_id
          if (taskId) m.onAttemptCompleted(attemptId, taskId, cost)
        } catch (err) { console.warn('[attemptLifecycle] cost attribution failed:', err.message) }
      })
      .catch(() => { /* module not loaded yet */ })
  }
}

/**
 * Persist a §01 §4.2 DecisionDraft onto the attempt row. Called once the
 * resolver has decided a tier and the dispatch engine is known. The draft
 * is serialised to JSON; engineUsed is the concrete engine name (e.g.
 * 'openclaw', 'claude-code', 'cursor', 'codex').
 *
 * @param {string} attemptId
 * @param {Object} decisionDraft   §01 §4.2 shape — do not mutate after persist
 * @param {string|null} engineUsed
 */
export function writeDecisionRecord(attemptId, decisionDraft, engineUsed) {
  const json = decisionDraft == null ? null : JSON.stringify(decisionDraft)
  attemptRepo.updateDecisionRecord(attemptId, json, engineUsed ?? null)
}

/**
 * Per-task pending decisions. runTask computes the §01 §4 record once before
 * dispatch and stashes it here; recordAttemptStart picks it up and stamps
 * every attempt row for that task (a single run may produce multiple
 * attempts — OC validation retries, CLI resume attempts — all sharing the
 * same decision). runTask clears the entry when execution completes.
 *
 * Single-process assumption (same as other stateful services in this codebase).
 * @type {Map<string, { record: Object, engine: string }>}
 */
const pendingDecisions = new Map()

export function setPendingDecision(taskId, record, engine) {
  if (!taskId) return
  pendingDecisions.set(taskId, { record, engine })
}

export function clearPendingDecision(taskId) {
  pendingDecisions.delete(taskId)
}

function consumePendingDecision(taskId, attemptId) {
  const pending = pendingDecisions.get(taskId)
  if (!pending) return
  writeDecisionRecord(attemptId, pending.record, pending.engine)
}
