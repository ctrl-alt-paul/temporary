/**
 * QA-task execution via the OC gateway.
 *
 * Runs a QA prompt, optionally injecting project test output when the
 * build ran on a CLI engine. Retries up to MAX_VALIDATION_ATTEMPTS on
 * invalid QA reports (missing recommendation, malformed BUG_FIXES JSON).
 * On a valid report, captures a deliverable.
 *
 * ⚠️  CONCERN #04 GAP — see docs/audit/system-concerns/00-index.md.
 * The QA report's recommendation (Ship / Fix Required / Block) is NOT
 * yet routed after capture on this execution path. `processQaCompletion`
 * (imported by taskRunnerService but unused at dispatch time) needs to
 * be called here. That's a behaviour change, scheduled as a follow-up
 * slice — this refactor slice moves code only.
 *
 * Extracted from taskRunnerService.js as part of M1 refactor (2026-04-20).
 * @module server/services/taskRunner/qaTask
 */
import * as taskRepo from '../../repos/taskRepo.js'
import * as projectRepo from '../../repos/projectRepo.js'
import { recordAttemptStart, recordAttemptEnd } from '../attemptLifecycle.js'
import { transitionTask } from '../taskService.js'
import { validateQaReport } from '../qaBugRoutingService.js'
import { runProjectTests } from '../../utils/testRunner.js'
import { getEffectiveEngine } from '../cliEngineService.js'
import { MAX_VALIDATION_ATTEMPTS } from '../../config.js'
import { emitProgress } from './sseProgress.js'
import {
  TASK_COMPLETE_MARKER,
  sendWithStallDetection,
  checkHistoryForCompletion,
  captureDeliverable,
  captureAttemptEvidencePostDeliverable,
} from './helpers.js'

export async function runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity = null) {
  let currentPrompt = prompt

  const project = projectRepo.findById(projectId)
  const task = taskRepo.findById(taskId)
  const projectPath = project?.path || null
  const qaRound = task?.qa_round || 1

  // QA Test Injection
  const effectiveEngine = project ? getEffectiveEngine(project, { engine_override: null, stage: 'test' }) : 'openclaw'
  if (effectiveEngine !== 'openclaw' && project?.test_command && projectPath) {
    try {
      emitProgress(projectId, 'task_progress', { taskId, message: 'Running project tests for QA context...' })
      const testOutput = await runProjectTests(projectPath, project.test_command)
      const testBlock = `\n\n## Automated Test Results\n\nThe following test results were captured by running \`${project.test_command}\`:\n\n\`\`\`\n${testOutput.slice(0, 5000)}\n\`\`\`\n\n**Use these results in your QA report.** If tests are failing, report those as bugs.\n`
      currentPrompt = testBlock + currentPrompt
    } catch (err) {
      console.warn(`[TaskRunner] QA test injection failed: ${err.message}`)
    }
  }

  for (let attempt = 1; attempt <= MAX_VALIDATION_ATTEMPTS; attempt++) {
    if (abortController.signal.aborted) {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    const attemptId = recordAttemptStart(taskId, attempt, sessionKey, model)

    if (attempt > 1) {
      emitProgress(projectId, 'task_progress', {
        taskId, message: `QA validation retry ${attempt}/${MAX_VALIDATION_ATTEMPTS}...`,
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
        taskRepo.updateFields(taskId, { validation_attempts: attempt })
        continue
      }
      responseText = historyText
    }

    // QA-specific validation: check report file on disk
    const qaValidation = validateQaReport(projectPath, qaRound)

    if (!qaValidation.valid && attempt < MAX_VALIDATION_ATTEMPTS) {
      const feedback = [
        '## QA Report Validation Failed\n',
        'Your QA report has the following issues:\n',
        ...qaValidation.issues.map(i => `✗ ${i}`),
        `\n**Fix the report file at docs/qa/round-${qaRound}.md to address the issues above,`,
        'then respond with your short summary ending with <!--TASK_COMPLETE--> on its own line.**',
      ].join('\n')

      emitProgress(projectId, 'task_validation_failed', {
        taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
        feedback: qaValidation.issues.join('; ').slice(0, 200),
      })

      currentPrompt = feedback
      taskRepo.updateFields(taskId, { validation_attempts: attempt })
      continue
    }

    if (!qaValidation.valid) {
      const reason = `QA report validation failed after ${attempt} attempts: ${qaValidation.issues.join(', ')}`
      console.warn(`[TaskRunner] ${reason} for task ${taskId} — blocking instead of auto-capturing`)
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_blocked', {
        taskId, reason, attempt, issues: qaValidation.issues,
      })
      // Capture evidence for blocked QA attempt so the Workflows page
      // shows the failure — same pattern as runStandardTask.
      captureAttemptEvidencePostDeliverable(attemptId, taskId)
      return
    }

    const qaValidationJson = {
      passed: qaValidation.valid,
      checks: (qaValidation.issues || []).map(i => ({ name: 'qa_report', passed: false, detail: i })),
    }
    await captureDeliverable(taskId, projectId, responseText, sessionKey, model, qaValidationJson)
    captureAttemptEvidencePostDeliverable(attemptId, taskId)
    // TODO(concern #04): after capture, call processQaCompletion(projectId, taskId, projectPath)
    // and act on its { recommendation, action } return — currently the only caller
    // is pipelineExecutor.executePipeline, which the scheduler-driven path never hits.
    return
  }
}
