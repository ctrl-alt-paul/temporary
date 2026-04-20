/**
 * Standard (non-engineering, non-QA) task execution via the OC gateway.
 *
 * Runs prompt + stall-detection, validates the deliverable, retries on
 * validation failure up to MAX_VALIDATION_ATTEMPTS, then captures the
 * deliverable on pass or blocks the task on exhausted retries.
 *
 * Extracted from taskRunnerService.js as part of M1 refactor (2026-04-20).
 * @module server/services/taskRunner/standardTask
 */
import * as taskRepo from '../../repos/taskRepo.js'
import { recordAttemptStart, recordAttemptEnd } from '../attemptLifecycle.js'
import { validateDeliverable } from '../validationService.js'
import { transitionTask } from '../taskService.js'
import { MAX_VALIDATION_ATTEMPTS } from '../../config.js'
import { emitProgress } from './sseProgress.js'
import {
  TASK_COMPLETE_MARKER,
  sendWithStallDetection,
  checkHistoryForCompletion,
  captureDeliverable,
  captureAttemptEvidencePostDeliverable,
  saveRecoveryFile,
} from './helpers.js'

export async function runStandardTask(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity = null) {
  let currentPrompt = prompt

  for (let attempt = 1; attempt <= MAX_VALIDATION_ATTEMPTS; attempt++) {
    if (abortController.signal.aborted) {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    const attemptId = recordAttemptStart(taskId, attempt, sessionKey, model)

    if (attempt > 1) {
      emitProgress(projectId, 'task_progress', {
        taskId, message: `Validation retry ${attempt}/${MAX_VALIDATION_ATTEMPTS}...`,
      })
    }

    const { text, usage, error } = await sendWithStallDetection(sessionKey, currentPrompt, model, abortController, abortController._hardTimeoutMs, onOcActivity)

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
          transitionTask(taskId, 'queued')
          emitProgress(projectId, 'task_failed', { taskId, error: 'Agent did not produce TASK_COMPLETE marker' })
          return
        }
        currentPrompt = 'Your response did not include the <!--TASK_COMPLETE--> marker. Please complete the task and end with the marker on its own line.'
        continue
      }
      responseText = historyText
    }

    const cleanResponse = responseText.replace(TASK_COMPLETE_MARKER, '').trim()

    const validation = await validateDeliverable(projectId, taskId, cleanResponse)

    if (!validation.passed && attempt < MAX_VALIDATION_ATTEMPTS) {
      const failedChecks = validation.checks.filter(c => !c.passed)
      const hasTaskPlanFailure = failedChecks.some(c => c.name === 'task_plan_present' || c.name === 'task_plan_valid')
      const feedbackLines = [
        '## Deliverable Validation Failed\n',
        ...failedChecks.map(c => `✗ **${c.name.replace(/_/g, ' ')}**: ${c.detail}`),
        '\n**Fix the issues above and try again. Follow the playbook output rules exactly.**',
      ]
      if (hasTaskPlanFailure) {
        feedbackLines.push('\n> **Reminder:** The full spec and `<!--TASK_PLAN ... TASK_PLAN-->` block must be written to `docs/spec.md`. Your response should be a short summary only — do NOT put the TASK_PLAN in your response.')
      }
      const feedback = feedbackLines.join('\n')

      emitProgress(projectId, 'task_validation_failed', {
        taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
        feedback: failedChecks.map(c => c.detail).join('; ').slice(0, 200),
      })

      currentPrompt = feedback
      taskRepo.updateFields(taskId, { validation_attempts: attempt })
      continue
    }

    if (!validation.passed) {
      const failedChecks = validation.checks.filter(c => !c.passed)
      const reason = `Validation failed after ${attempt} attempts: ${failedChecks.map(c => c.name).join(', ')}`
      console.warn(`[TaskRunner] ${reason} for task ${taskId} — blocking instead of auto-capturing`)
      await saveRecoveryFile(projectId, taskId, cleanResponse)
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_blocked', {
        taskId, reason, attempt, failedChecks: failedChecks.map(c => ({ name: c.name, detail: c.detail })),
      })
      // Still capture evidence for the blocked attempt so the Workflows
      // page surfaces the failure. No deliverable → skeleton artifacts
      // only, but executeValidation will run and produce a fail row.
      captureAttemptEvidencePostDeliverable(attemptId, taskId)
      return
    }

    await captureDeliverable(taskId, projectId, responseText, sessionKey, model, validation)
    captureAttemptEvidencePostDeliverable(attemptId, taskId)
    return
  }
}
