/**
 * Engineering-build task execution via the OC gateway.
 *
 * Unlike the standard path, engineering tasks produce code on disk. The
 * flow: run prompt → create deliverable → run processEngineeringCompletion
 * (tests + lint + git commit) → loop with feedback if validation fails.
 * Hits MAX_VALIDATION_ATTEMPTS before giving up.
 *
 * Extracted from taskRunnerService.js as part of M1 refactor (2026-04-20).
 * @module server/services/taskRunner/engineeringTask
 */
import { getDb } from '../../db/sqlite.js'
import * as taskRepo from '../../repos/taskRepo.js'
import * as projectRepo from '../../repos/projectRepo.js'
import { recordAttemptStart, recordAttemptEnd } from '../attemptLifecycle.js'
import { createDeliverable, processEngineeringCompletion } from '../orchestratorService.js'
import { transitionTask } from '../taskService.js'
import { MAX_VALIDATION_ATTEMPTS } from '../../config.js'
import { emitProgress } from './sseProgress.js'
import {
  TASK_COMPLETE_MARKER,
  sendWithStallDetection,
  checkHistoryForCompletion,
  captureAttemptEvidencePostDeliverable,
  updateDeliverableValidationJson,
  getCumulativeUsage,
  extractFilePaths,
  saveRecoveryFile,
} from './helpers.js'

export async function runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, initialPrompt, abortController, onOcActivity = null) {
  let validationFeedback = null

  for (let attempt = 1; attempt <= MAX_VALIDATION_ATTEMPTS; attempt++) {
    if (abortController.signal.aborted) {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    const prompt = attempt === 1 ? initialPrompt : validationFeedback

    const attemptId = recordAttemptStart(taskId, attempt, sessionKey, model)

    emitProgress(projectId, 'task_progress', {
      taskId, message: attempt === 1 ? 'Running...' : `Validation retry ${attempt}/${MAX_VALIDATION_ATTEMPTS}...`,
    })

    const { text, usage, error } = await sendWithStallDetection(sessionKey, prompt, model, abortController, abortController._hardTimeoutMs, onOcActivity)

    if (error === 'Aborted') {
      recordAttemptEnd(attemptId, usage, model, 'aborted')
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    if (error) {
      recordAttemptEnd(attemptId, usage, model, 'failed')
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_failed', { taskId, error })
      return
    }

    recordAttemptEnd(attemptId, usage, model, 'completed')

    let responseText = text
    if (!text.includes(TASK_COMPLETE_MARKER)) {
      const historyText = await checkHistoryForCompletion(sessionKey)
      if (!historyText) {
        if (attempt >= MAX_VALIDATION_ATTEMPTS) {
          transitionTask(taskId, 'blocked')
          emitProgress(projectId, 'task_blocked', { taskId, reason: 'No completion marker after all attempts' })
          return
        }
        validationFeedback = 'Your previous response did not include the <!--TASK_COMPLETE--> marker. Please complete the task and end with the marker.'
        continue
      }
      responseText = historyText
    }

    const cleanResponse = responseText.replace(TASK_COMPLETE_MARKER, '').trim()

    const cumulative = getCumulativeUsage(taskId)
    const engProjectPath = projectRepo.findPathById(projectId)
    const filePaths = extractFilePaths(cleanResponse, engProjectPath)

    try {
      createDeliverable({
        task_id: taskId, project_id: projectId,
        department_id: 'engineering',
        content: cleanResponse,
        summary: cleanResponse.slice(0, 200),
        model_used: model, session_key: sessionKey,
        tokens_input: cumulative.total_input,
        tokens_output: cumulative.total_output,
        cost_usd: cumulative.total_cost,
        files_json: filePaths.length > 0 ? JSON.stringify(filePaths.map(p => ({ path: p, status: 'created' }))) : undefined,
      })
    } catch (err) {
      console.error(`[TaskRunner] Deliverable creation failed: ${err.message}`)
      await saveRecoveryFile(projectId, taskId, cleanResponse)
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
      return
    }

    taskRepo.updateFields(taskId, { validation_attempts: attempt })

    emitProgress(projectId, 'task_validating', { taskId, attempt })

    let validationResult
    try {
      validationResult = await processEngineeringCompletion(projectId, taskId)
    } catch (err) {
      console.error(`[TaskRunner] Validation error: ${err.message}`)
      emitProgress(projectId, 'task_failed', { taskId, error: `Validation error: ${err.message}` })
      return
    }

    // Persist the validation result onto the just-created deliverable so
    // downstream readers (Workflows page, os evidence enrichment) can see
    // what was validated and how it graded.
    updateDeliverableValidationJson(taskId, validationResult)

    console.log(`[CliTask] Validation result: passed=${validationResult.passed}, blocked=${validationResult.blocked}`)
    if (validationResult.passed) {
      const cumFinal = getCumulativeUsage(taskId)
      emitProgress(projectId, 'task_validated', {
        taskId, commitHash: validationResult.commitResult?.hash, attempt,
        totalCost: cumFinal.total_cost,
      })
      emitProgress(projectId, 'task_complete', {
        taskId, tokensInput: cumFinal.total_input, tokensOutput: cumFinal.total_output,
        costUsd: cumFinal.total_cost, attempts: attempt,
      })
      captureAttemptEvidencePostDeliverable(attemptId, taskId)
      return
    }

    if (validationResult.blocked || attempt >= MAX_VALIDATION_ATTEMPTS) {
      const cumFinal = getCumulativeUsage(taskId)
      emitProgress(projectId, 'task_blocked', {
        taskId, reason: `Validation failed ${attempt} time(s)`, attempt,
        totalCost: cumFinal.total_cost,
      })
      captureAttemptEvidencePostDeliverable(attemptId, taskId)
      return
    }

    validationFeedback = validationResult.feedback
    emitProgress(projectId, 'task_validation_failed', {
      taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
      feedback: typeof validationFeedback === 'string' ? validationFeedback.slice(0, 200) : 'Validation failed',
    })

    // Capture evidence BEFORE the deliverable is wiped for the retry —
    // otherwise the failing attempt has no persisted evidence. The writer
    // reads from task_deliverables, so we must fire here while it exists.
    captureAttemptEvidencePostDeliverable(attemptId, taskId)

    const db = getDb()
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(taskId)
    taskRepo.updateStatus(taskId, 'in_progress')
  }
}
