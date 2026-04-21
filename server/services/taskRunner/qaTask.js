/**
 * QA-task execution via the OC gateway.
 *
 * Runs a QA prompt, optionally injecting project test output when the
 * build ran on a CLI engine. Retries up to MAX_VALIDATION_ATTEMPTS on
 * invalid QA reports (missing recommendation, malformed BUG_FIXES JSON).
 * On a valid report, captures a deliverable.
 *
 * Known issues affecting this module are tracked in docs/audit/open-issues.md.
 *
 * @module server/services/taskRunner/qaTask
 */
import * as taskRepo from '../../repos/taskRepo.js'
import * as projectRepo from '../../repos/projectRepo.js'
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import { recordAttemptStart, recordAttemptEnd } from '../attemptLifecycle.js'
import { transitionTask } from '../taskService.js'
import { validateQaReport, processQaCompletion, materialiseQaFixes } from '../qaBugRoutingService.js'
import { directAdvance } from '../gateService.js'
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

    // Route the QA recommendation. Until this was wired into the scheduler
    // path, QA "Fix Required" / "Block" outcomes were silently treated as
    // Ship — `processQaCompletion` only fired from `pipelineExecutor` (the
    // legacy path), so every autonomous/supervised real project skipped the
    // quality gate. See open-issues.md #001.
    await routeQaRecommendation(projectId, taskId, projectPath)
    return
  }
}

/**
 * Act on the QA report's recommendation after the deliverable has been
 * captured. Three outcomes:
 *   - `continue` + recommendation `ship` → advance the gate test → launch.
 *   - `pause` → fix tasks + re-test task are already created by
 *     processQaCompletion; emit a `qa_bugs_found` event so the CEO sees
 *     them and log a QA_RECOMMENDATION_PARSED audit. Gate does NOT advance.
 *   - `auto_resume` → fix tasks + re-test created; log the intent. Full
 *     scheduler-path auto-resume (send project back to build, materialise
 *     fix tasks into work_queue) is tracked in open-issues.md #001b.
 *
 * Wrapped in try/catch so a routing failure never kills the calling task
 * run — the deliverable is already captured; worst-case the CEO reviews
 * manually.
 */
async function routeQaRecommendation(projectId, taskId, projectPath) {
  const db = getDb()
  try {
    const qaResult = await processQaCompletion(projectId, taskId, projectPath)

    logAudit(
      db,
      'QA_RECOMMENDATION_PARSED',
      'task',
      taskId,
      projectId,
      `QA recommendation: ${qaResult.recommendation ?? 'unknown'} (action: ${qaResult.action})`,
      {
        action: qaResult.action,
        recommendation: qaResult.recommendation,
        bugCount: qaResult.bugCount ?? 0,
        round: qaResult.round,
        fixTaskIds: qaResult.fixTaskIds,
        qaTaskId: qaResult.qaTaskId,
        reason: qaResult.reason,
      },
    )

    if (qaResult.action === 'continue' && qaResult.recommendation === 'ship') {
      emitProgress(projectId, 'task_progress', { taskId, message: 'QA: Ship ✅ — advancing to launch' })
      try {
        await directAdvance(projectId, 'QA passed — auto-advancing stage')
      } catch (e) {
        console.error('[TaskRunner] directAdvance after QA ship failed:', e.message)
      }
      return
    }

    if (qaResult.action === 'pause') {
      emitProgress(projectId, 'qa_bugs_found', {
        taskId,
        recommendation: qaResult.recommendation,
        bugCount: qaResult.bugCount,
        round: qaResult.round,
        fixTaskIds: qaResult.fixTaskIds || [],
        qaTaskId: qaResult.qaTaskId || null,
        reason: qaResult.reason,
      })
      return
    }

    if (qaResult.action === 'auto_resume') {
      // L5 — Dex has authority to auto-run QA fixes (stage qa_bug_routing='auto'
      // OR authority grants auto_run_qa_fixes). Materialise the fix + re-test
      // tasks now so the scheduler can pick them up; checkPlanGate's qa_fix_of
      // branch then allows the fix task to dispatch despite project.stage being
      // ahead of task.stage.
      const mat = await materialiseQaFixes(projectId, taskId)
      emitProgress(projectId, 'qa_bugs_found', {
        taskId,
        recommendation: qaResult.recommendation,
        bugCount: qaResult.bugCount,
        round: qaResult.round,
        fixTaskIds: qaResult.fixTaskIds,
        qaTaskId: qaResult.qaTaskId,
        autoResume: true,
        materialised: mat.materialised,
      })
      logAudit(
        db,
        'QA_AUTO_RESUME_TRIGGERED',
        'task',
        taskId,
        projectId,
        `QA auto-resume: ${mat.materialised ? 'fix tasks materialised' : 'skipped (no pending tasks)'}`,
        {
          materialised: mat.materialised,
          reason: mat.reason,
          cancelled_wq_rows: mat.cleaned,
          fixTaskIds: qaResult.fixTaskIds,
        },
      )
      return
    }
  } catch (err) {
    console.error(`[TaskRunner] routeQaRecommendation failed for task ${taskId}: ${err.message}`)
    try {
      logAudit(
        db,
        'QA_RECOMMENDATION_PARSED',
        'task',
        taskId,
        projectId,
        `QA recommendation routing errored: ${err.message}`,
        { error: err.message },
      )
    } catch { /* best effort */ }
  }
}

export const __test__ = { routeQaRecommendation }
