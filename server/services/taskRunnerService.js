/**
 * Task Runner Service — server-side task and pipeline execution.
 * Entry point for running single tasks and pipelines.
 *
 * Key responsibilities retained here:
 * - Execute single tasks via OC gateway HTTP API (engineering, standard, QA)
 * - Route tasks to CLI engine or OC gateway
 * - Stall detection + nudging (OC gateway path)
 * - Pipeline entry point (runPipeline) — delegates to pipelineExecutor
 * - SSE progress events and client management
 * - Task abort
 *
 * Extracted modules:
 * - CLI task execution: cliTaskRunner.js
 * - Pipeline orchestration: pipelineExecutor.js
 * @module server/services/taskRunnerService
 */
import { getDb } from '../db/sqlite.js'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import * as taskRepo from '../repos/taskRepo.js'
import * as pipelineRepo from '../repos/pipelineRepo.js'
import * as attemptRepo from '../repos/attemptRepo.js'
import { recordAttemptStart, recordAttemptEnd, clearPendingDecision } from './attemptLifecycle.js'
import { stashForRun as stashDecisionForRun } from './dex/runDecision.js'
import * as projectRepo from '../repos/projectRepo.js'
import { join } from 'node:path'
import { randomUUID } from 'crypto'
import { sendAndStream, getGatewayConfig } from './gatewayHttpClient.js'
import { setSessionLabel, getChatHistory, abortChat } from './gatewayWsUtil.js'
import { buildTaskPrompt, buildCliTaskPrompt, createDeliverable, processEngineeringCompletion } from './orchestratorService.js'
import { validateDeliverable } from './validationService.js'
import { transitionTask, getTask, startTask } from './taskService.js'
import { isAutoApproval, getWireframeMode, isWireframeTask, getBuildEngine, resolveStageEngine, resolveStageModel, getExecutionSettings } from './stageSettingsService.js'
import { processQaCompletion, validateQaReport } from './qaBugRoutingService.js'
import { directAdvance } from './gateService.js'
import { getEffectiveEngine, getEffectiveModel, spawnCliEngine, writeCliSystemPrompt, writeCursorTaskRules, cleanupCliFiles, checkEngineAvailability, checkEngineAuth } from './cliEngineService.js'
import { discardChanges, getGitDiffSummary, getHeadHash, findBaselineHash, ensureCursorGitignore } from '../utils/git.js'
import { captureTaskAttemptEvidence } from './osTaskEvidenceCapture.js'
import { runProjectTests } from '../utils/testRunner.js'
import { getTranscriptPath, readTranscript } from './transcriptService.js'
import { createSseClientManager } from '../utils/sse.js'
import { MAX_VALIDATION_ATTEMPTS } from '../config.js'
import { runCliEngineeringTask, runCliGenericTask } from './cliTaskRunner.js'
import { NotFoundError, ValidationError, PipelineRunningError, ConflictError } from '../utils/errors.js'
import { executePipeline, cancelPipeline as cancelPipelineImpl, getPipelineStatus as getPipelineStatusImpl, recoverRunningPipelines as recoverRunningPipelinesImpl, getPipelineRuns as getPipelineRunsImpl, initPipelineExecutor, STAGE_ORDER } from './pipelineExecutor.js'

// ─── Constants ──────────────────────────────────────────────────────────────

const TASK_COMPLETE_MARKER = '<!--TASK_COMPLETE-->'
const STALL_CHECK_INTERVAL_MS = 2 * 60 * 1000
const STALL_THRESHOLD_MS = 25 * 60 * 1000
const MAX_NUDGES = 2
// Fallback used only when a project has execution timeout disabled — keeps runaway sessions bounded.
const DEFAULT_HARD_TIMEOUT_MS = 30 * 60 * 1000
const INTER_TASK_DELAY_MS = 1000
const STAGE_EMOJIS = { spec: '📐', design: '🎨', build: '🔨', test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈' }

const NUDGE_PROMPT = 'Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with <!--TASK_COMPLETE--> on its own line.'

// ─── State ──────────────────────────────────────────────────────────────────

const activeAbortControllers = new Map()

/** Set status_reason on a task (visible in UI). */
function setTaskStatusReason(taskId, reason) {
  taskRepo.updateFields(taskId, { status_reason: reason })
}

/** Clear status_reason when task starts. */
function clearTaskStatusReason(taskId) {
  taskRepo.updateFields(taskId, { status_reason: null })
}

// SSE client manager for pipeline progress events
const sseManager = createSseClientManager()

// ─── SSE Progress Events ────────────────────────────────────────────────────

/**
 * Emit a progress event to connected SSE clients and persist to pipeline log.
 */
function emitProgress(projectId, event, data) {
  const entry = { time: new Date().toISOString(), event, ...data }

  const clientCount = sseManager.getClientCount(projectId)
  if (event === 'task_complete' || event === 'task_blocked' || event === 'task_started') {
    console.log(`[SSE] Emitting ${event} to ${clientCount} client(s) for project ${projectId}`)
  }
  sseManager.broadcast(projectId, event, data)

  const run = pipelineRepo.findActiveByProjectId(projectId)
  if (run) {
    const log = JSON.parse(run.log_json || '[]')
    log.push(entry)
    pipelineRepo.updateLog(run.id, JSON.stringify(log))
  }
}

/**
 * Register an SSE client for a project.
 */
export function addSseClient(projectId, res) {
  sseManager.addClient(projectId, res)
}

// ─── Initialize Pipeline Executor ──────────────────────────────────────────

initPipelineExecutor({
  executeTask,
  activeAbortControllers,
  emitProgress,
  captureDeliverable,
})

// ─── File Path Extraction ───────────────────────────────────────────────────

/**
 * Extract file paths mentioned in a deliverable text. When a `projectPath`
 * is supplied, results are filtered to paths that actually resolve to an
 * existing file under that project directory — so the manifest reflects
 * files that exist, not every path the model happened to name.
 *
 * The model frequently mentions files it *read* or *plans to touch*; those
 * should not appear in the file manifest. Disk existence is a crude proxy
 * for "was actually created", but it's correct more often than not.
 */
function extractFilePaths(text, projectPath = null) {
  const regex = /(?:docs|src|tests|scripts|public|assets|server|lib|config)\/[\w\-./]+\.(?:md|ts|tsx|js|jsx|json|css|html|sql|yaml|yml|toml|env)/g
  const paths = []
  let match
  while ((match = regex.exec(text)) !== null) {
    if (!paths.includes(match[0])) paths.push(match[0])
  }

  if (!projectPath) return paths
  const resolvedRoot = projectPath.replace(/^~/, homedir())
  return paths.filter(p => {
    try {
      return existsSync(join(resolvedRoot, p))
    } catch {
      return false
    }
  })
}

// ─── Phase E veto short-circuit ─────────────────────────────────────────────

/**
 * Specialist veto fired — pause the task, emit a receipt-producing audit row,
 * and push a warn-severity notification with three inline resolution actions.
 * No attempt row is created; the decision record was already stashed and will
 * persist when the CEO resumes (via resolve-veto API) or when the next
 * attempt starts after upgrade.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §3.3–3.4
 */
async function pauseTaskForVeto(taskId, task, veto) {
  try {
    transitionTask(taskId, 'paused_quality_floor')
    setTaskStatusReason(taskId, veto.details || 'Quality-floor veto')
    emitProgress(task.project_id, 'task_paused_quality_floor', {
      taskId, title: task.title, veto,
    })
    const dispatcher = await import('./notificationDispatcher.js')
    dispatcher.process({
      event_type: 'TASK_QUALITY_FLOOR_VETO',
      project_id: task.project_id,
      entity_type: 'task',
      entity_id: taskId,
      title: 'Quality-floor veto fired',
      body: `Task "${task.title}" — ${veto.details || 'specialist vetoed the proposed tier'}`,
      actions: [
        { type: 'approve_higher_tier', label: 'Approve tier upgrade', task_id: taskId },
        { type: 'wait_credits', label: 'Wait for credits reset', task_id: taskId },
        { type: 'force_run', label: 'Force-run (rationale required)', task_id: taskId },
      ],
      deep_link: `/projects/${task.project_id}?task=${taskId}`,
    })
  } catch (err) {
    console.error(`[TaskRunner] pauseTaskForVeto failed for task ${taskId}: ${err.message}`)
  }
}

// ─── Attempt Tracking ───────────────────────────────────────────────────────

/**
 * Post-deliverable evidence capture for OC-gateway attempts. Delegates
 * to the shared osTaskEvidenceCapture helper so the CLI runner can
 * reuse the same logic.
 */
function captureAttemptEvidencePostDeliverable(attemptId, _taskId) {
  captureTaskAttemptEvidence(attemptId, { engine: 'openclaw' })
}

/** Update a deliverable's validation_json column post-hoc. Used by the
 *  engineering path where validation runs after createDeliverable. */
function updateDeliverableValidationJson(taskId, validationResult) {
  if (!validationResult) return
  try {
    getDb().prepare(
      "UPDATE task_deliverables SET validation_json = ? WHERE task_id = ? AND archived_at IS NULL"
    ).run(JSON.stringify(validationResult), taskId)
  } catch (err) {
    console.warn(`[TaskRunner] deliverable validation_json update failed: ${err?.message || err}`)
  }
}

function getCumulativeUsage(taskId) {
  return attemptRepo.getCumulativeUsage(taskId)
}

// ─── Core: Send Prompt with Stall Detection ─────────────────────────────────

async function sendWithStallDetection(sessionKey, prompt, model, abortController, timeoutMs = DEFAULT_HARD_TIMEOUT_MS, onActivity = null) {
  let totalUsage = { prompt_tokens: 0, completion_tokens: 0 }
  let nudgeCount = 0

  const timeoutHandle = timeoutMs && timeoutMs > 0
    ? setTimeout(() => {
        if (!abortController.signal.aborted) {
          console.log(`[TaskRunner] Task timed out after ${timeoutMs / 60000} minutes`)
          abortController.abort()
        }
      }, timeoutMs)
    : null

  try {
    const result = await sendAndStream(sessionKey, prompt, {
      model,
      signal: abortController.signal,
      onDelta: onActivity ? () => onActivity() : undefined,
    })

    totalUsage.prompt_tokens += result.usage.prompt_tokens
    totalUsage.completion_tokens += result.usage.completion_tokens

    if (result.error) return { text: result.text, usage: totalUsage, error: result.error }

    if (result.text.includes(TASK_COMPLETE_MARKER)) {
      return { text: result.text, usage: totalUsage, error: null }
    }

    const historyText = await checkHistoryForCompletion(sessionKey)
    if (historyText) {
      return { text: historyText, usage: totalUsage, error: null }
    }

    while (nudgeCount < MAX_NUDGES && !abortController.signal.aborted) {
      nudgeCount++
      console.log(`[TaskRunner] No TASK_COMPLETE after stream end — nudging (${nudgeCount}/${MAX_NUDGES})`)

      const nudgeResult = await sendAndStream(sessionKey, NUDGE_PROMPT, {
        model,
        signal: abortController.signal,
        onDelta: onActivity ? () => onActivity() : undefined,
      })

      totalUsage.prompt_tokens += nudgeResult.usage.prompt_tokens
      totalUsage.completion_tokens += nudgeResult.usage.completion_tokens

      if (nudgeResult.error) return { text: nudgeResult.text, usage: totalUsage, error: nudgeResult.error }

      if (nudgeResult.text.includes(TASK_COMPLETE_MARKER)) {
        return { text: nudgeResult.text, usage: totalUsage, error: null }
      }

      const historyAfterNudge = await checkHistoryForCompletion(sessionKey)
      if (historyAfterNudge) {
        return { text: historyAfterNudge, usage: totalUsage, error: null }
      }
    }

    return { text: result.text, usage: totalUsage, error: null }
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
  }
}

// ─── Core: Run Single Task ──────────────────────────────────────────────────

/**
 * Run a task. Phase E §02 extends options with `mode` and `caller` so Dex-
 * orchestrated calls can be distinguished from CEO button presses; existing
 * callers that pass `{}` keep the legacy manual behaviour (CEO intent).
 *
 * @param {string} taskId
 * @param {Object} [options]
 * @param {'manual'|'orchestrated'} [options.mode]         default 'manual'
 * @param {'ceo'|'dex'|string} [options.caller]            default 'ceo'
 * @param {Object|null} [options.pinned_override]          { engine, model } for orchestrated pin
 * @param {boolean} [options._isRetry]                     internal
 */
export async function runTask(taskId, options = {}) {
  const db = getDb()
  const task = getTask(taskId)
  if (!task) throw new NotFoundError('Task', taskId)

  const projectId = task.project_id
  const runningPipeline = pipelineRepo.findRunningByProjectId(projectId)
  if (runningPipeline) throw new PipelineRunningError(projectId)

  const mode = options.mode || 'manual'
  const caller = options.caller || 'ceo'
  const pinnedOverride = options.pinned_override || null

  startTask(taskId)
  clearTaskStatusReason(taskId)

  attemptRepo.deleteByTaskId(taskId)

  const abortController = new AbortController()
  activeAbortControllers.set(taskId, abortController)

  try {
    await executeTask(taskId, projectId, abortController, { mode, caller, pinnedOverride })
  } finally {
    activeAbortControllers.delete(taskId)
    clearPendingDecision(taskId)
  }

  // Auto-Retry
  if (!options._isRetry) {
    const execSettings = getExecutionSettings(projectId)
    if (execSettings.auto_retry_enabled) {
      const updatedTask = getTask(taskId)
      if (updatedTask?.status === 'blocked') {
        const currentAttempts = db.prepare(
          'SELECT COUNT(*) as fresh_cycles FROM task_run_attempts WHERE task_id = ? AND session_key NOT LIKE ?'
        ).get(taskId, '%resume%')
        const freshCycles = currentAttempts?.fresh_cycles || 1

        if (freshCycles <= execSettings.auto_retry_max) {
          console.log(`[TaskRunner] Auto-retry: task ${taskId} blocked, retry ${freshCycles}/${execSettings.auto_retry_max}`)
          emitProgress(projectId, 'task_progress', {
            taskId, message: `Auto-retry ${freshCycles}/${execSettings.auto_retry_max}...`,
          })

          try {
            const { resetTask } = await import('./taskResetService.js')
            await resetTask(taskId)
          } catch (err) {
            console.error(`[TaskRunner] Auto-retry reset failed: ${err.message}`)
            return
          }

          try {
            await runTask(taskId, { ...options, _isRetry: true })
          } catch (err) {
            console.error(`[TaskRunner] Auto-retry re-run failed: ${err.message}`)
          }
        } else {
          console.log(`[TaskRunner] Auto-retry exhausted for task ${taskId} (${freshCycles}/${execSettings.auto_retry_max})`)
          emitProgress(projectId, 'pipeline_paused', {
            stage: updatedTask.stage,
            reason: `Auto-retry exhausted after ${execSettings.auto_retry_max} attempts`,
          })
        }
      }
    }
  }
}

/**
 * Internal task execution — separated from runTask so pipeline can also call it.
 * @param {Object} [runCtx]       Phase E run context ({ mode, caller, pinnedOverride })
 */
function executeTask(taskId, projectId, abortController, runCtx = { mode: 'manual', caller: 'ceo', pinnedOverride: null }) {
  const db = getDb()
  const task = getTask(taskId)

  const execSettings = getExecutionSettings(projectId)

  // Hard timeout: aborts the task even if the agent is still generating. When disabled, no cap is applied.
  const hardTimeoutMs = execSettings.timeout_enabled
    ? execSettings.timeout_minutes * 60 * 1000
    : null
  abortController._hardTimeoutMs = hardTimeoutMs

  const hardTimeoutHandle = hardTimeoutMs && hardTimeoutMs > 0
    ? setTimeout(() => {
        if (!abortController.signal.aborted) {
          console.log(`[TaskRunner] Hard timeout fired: ${execSettings.timeout_minutes}m for task ${taskId}`)
          setTaskStatusReason(taskId, `Task aborted after ${execSettings.timeout_minutes}m hard-timeout limit`)
          abortController.abort()
        }
      }, hardTimeoutMs)
    : null

  return (async () => {
    try {
      await executeTaskInner(taskId, projectId, abortController, runCtx)
    } finally {
      if (hardTimeoutHandle) clearTimeout(hardTimeoutHandle)
    }
  })()
}

/**
 * Inner task execution — contains the actual routing logic.
 * Phase E: builds + stashes the §01 §4 decision record once per task run so
 * attemptLifecycle stamps every attempt row.
 */
async function executeTaskInner(taskId, projectId, abortController, runCtx = { mode: 'manual', caller: 'ceo', pinnedOverride: null }) {
  const task = getTask(taskId)

  const project = projectRepo.findById(projectId)
  const stageEngineOverride = resolveStageEngine(projectId, task.stage, task.engine_override)
  const engine = getEffectiveEngine(project, task, stageEngineOverride !== task.engine_override ? stageEngineOverride : null)

  // Phase E — compute once, stamp every attempt for this run. Returns
  // { veto } when the specialist vetoes the tier pick; we short-circuit and
  // pause the task before dispatch.
  const { veto } = stashDecisionForRun(task, project, engine, runCtx) || {}
  if (veto) {
    await pauseTaskForVeto(taskId, task, veto)
    return
  }

  const isEngineeringBuild = task.department_id === 'engineering' && task.stage === 'build'
  const isQaTask = task.department_id === 'qa'

  if (engine !== 'openclaw') {
    const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
    console.log(`[TaskRunner] Routing task ${taskId} (${task.stage}/${task.department_id}) to CLI engine: ${engine}`)
    const cliSessionKey = `cli:${engine}:${taskId}:1`
    emitProgress(projectId, 'task_started', {
      taskId, title: task.title, stage: task.stage, engine,
      sessionKey: cliSessionKey,
      message: `Running via ${engineLabel}`,
    })
    if (isEngineeringBuild) {
      await runCliEngineeringTask(engine, taskId, projectId, abortController, emitProgress)
    } else {
      await runCliGenericTask(engine, taskId, projectId, abortController, emitProgress)
    }
    return
  }

  // OC Gateway Path
  const promptData = buildTaskPrompt(taskId)
  const { prompt, sessionKey, model, isEngineering } = promptData

  console.log(`[TaskRunner] Routing task ${taskId} (${task.stage}/${task.department_id}) to OC gateway — model: ${model || '(gateway default)'}, session: ${sessionKey}`)

  const runId = sessionKey.match(/:run-([^:]+)$/)?.[1] || sessionKey.slice(-8)
  const emoji = STAGE_EMOJIS[task.stage] || '📋'
  const label = `${emoji} ${task.title} [${runId}]`

  emitProgress(projectId, 'task_started', {
    taskId, title: task.title, stage: task.stage, sessionKey,
    message: 'Running via OpenClaw',
  })

  const labelPromise = (async () => {
    await new Promise(r => setTimeout(r, 2000))
    try {
      await setSessionLabel(sessionKey, label)
    } catch (err) {
      console.warn(`[TaskRunner] Failed to set session label: ${err.message}`)
    }
  })()

  let lastOcProgressEmit = 0
  const OC_PROGRESS_THROTTLE_MS = 10_000
  const onOcActivity = () => {
    const now = Date.now()
    if (now - lastOcProgressEmit > OC_PROGRESS_THROTTLE_MS) {
      lastOcProgressEmit = now
      emitProgress(projectId, 'task_progress', { taskId, message: 'Agent working...' })
    }
  }

  if (isEngineeringBuild) {
    await runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity)
  } else if (isQaTask) {
    await runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity)
  } else {
    await runStandardTask(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity)
  }

  await labelPromise.catch(() => {})
}

// ─── OC Gateway: Standard Task ─────────────────────────────────────────────

async function runStandardTask(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity = null) {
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

// ─── OC Gateway: Engineering Task ───────────────────────────────────────────

async function runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, initialPrompt, abortController, onOcActivity = null) {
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

// ─── OC Gateway: QA Task ────────────────────────────────────────────────────

async function runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity = null) {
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
    return
  }
}

// ─── Deliverable Capture ────────────────────────────────────────────────────

async function captureDeliverable(taskId, projectId, text, sessionKey, model, validation = null) {
  const cleanResponse = text.replace(TASK_COMPLETE_MARKER, '').trim()
  const cumulative = getCumulativeUsage(taskId)
  const projectPath = projectRepo.findPathById(projectId)
  const filePaths = extractFilePaths(cleanResponse, projectPath)
  const task = getTask(taskId)

  try {
    createDeliverable({
      task_id: taskId, project_id: projectId,
      department_id: task?.department_id || undefined,
      content: cleanResponse,
      summary: cleanResponse.slice(0, 200),
      model_used: model, session_key: sessionKey,
      tokens_input: cumulative.total_input,
      tokens_output: cumulative.total_output,
      cost_usd: cumulative.total_cost,
      files_json: filePaths.length > 0 ? JSON.stringify(filePaths.map(p => ({ path: p, status: 'created' }))) : undefined,
      validation_json: validation ? JSON.stringify(validation) : undefined,
    })

    emitProgress(projectId, 'task_complete', {
      taskId, tokensInput: cumulative.total_input, tokensOutput: cumulative.total_output,
      costUsd: cumulative.total_cost, attempts: cumulative.attempt_count,
    })
  } catch (err) {
    console.error(`[TaskRunner] Deliverable creation failed: ${err.message}`)
    await saveRecoveryFile(projectId, taskId, cleanResponse)
    transitionTask(taskId, 'blocked')
    emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
  }
}

// ─── Core: Run Pipeline ─────────────────────────────────────────────────────

/**
 * Run a pipeline. Phase E §02 §4.6 surfaces mode/caller so Dex-initiated
 * pipeline starts (dex.start_pipeline) run orchestrated, while CEO-initiated
 * starts (POST /api/projects/:id/pipeline/start) default to manual.
 *
 * @param {string} projectId
 * @param {string} fromStage
 * @param {Object} [options]
 * @param {'manual'|'orchestrated'} [options.mode]
 * @param {'ceo'|'dex'|string} [options.caller]
 * @param {Object|null} [options.pinned_override]
 */
export async function runPipeline(projectId, fromStage, options = {}) {
  const existingPipeline = pipelineRepo.findRunningByProjectId(projectId)
  if (existingPipeline) throw new PipelineRunningError(projectId)

  const activeTask = taskRepo.findActiveByProject(projectId)
  if (activeTask) throw new ConflictError(`Task "${activeTask.title}" is already in progress`)

  const startIdx = STAGE_ORDER.indexOf(fromStage)
  if (startIdx < 0) throw new ValidationError(`Invalid stage: ${fromStage}`)

  const pipelineId = randomUUID()
  const db = getDb()
  db.prepare(`
    INSERT INTO pipeline_runs (id, project_id, status, from_stage, current_stage, log_json, started_at, updated_at)
    VALUES (?, ?, 'running', ?, ?, '[]', datetime('now'), datetime('now'))
  `).run(pipelineId, projectId, fromStage, fromStage)

  emitProgress(projectId, 'pipeline_started', { projectId, fromStage })

  const abortController = new AbortController()
  activeAbortControllers.set(`pipeline:${projectId}`, abortController)

  const runCtx = {
    mode: options.mode || 'manual',
    caller: options.caller || 'ceo',
    pinnedOverride: options.pinned_override || null,
  }

  try {
    await executePipeline(pipelineId, projectId, startIdx, abortController, runCtx)
  } finally {
    activeAbortControllers.delete(`pipeline:${projectId}`)
  }
}

// ─── Abort / Cancel ─────────────────────────────────────────────────────────

export async function abortTask(taskId) {
  const controller = activeAbortControllers.get(taskId)
  if (controller) controller.abort()

  const task = getTask(taskId)
  if (task?.status === 'in_progress' || task?.status === 'validating') {
    const lastAttempt = attemptRepo.findLastSessionKey(taskId)
    const isCliTask = lastAttempt?.session_key?.startsWith('cli:')

    if (isCliTask) {
      const projectPath = projectRepo.findPathById(task.project_id)
      if (projectPath) {
        const resolvedPath = projectPath.startsWith('/') ? projectPath : join(homedir(), '.openclaw/workspace/projects', projectPath)
        console.log(`[TaskRunner] Discarding CLI changes for cancelled task ${taskId}`)
        try {
          const baseline = await findBaselineHash(resolvedPath)
          await discardChanges(resolvedPath, baseline)
        } catch (err) {
          console.warn(`[TaskRunner] Failed to discard changes: ${err.message}`)
          try { await discardChanges(resolvedPath) } catch {}
        }
      }
    } else if (lastAttempt?.session_key) {
      try { await abortChat(lastAttempt.session_key, '') } catch (err) {
        console.warn(`[TaskRunner] WS abort failed: ${err.message}`)
      }
    }

    attemptRepo.deleteByTaskId(taskId)
    try { transitionTask(taskId, 'queued') } catch {}
  }

  emitProgress(task?.project_id, 'task_cancelled', { taskId })
}

export async function cancelPipeline(projectId) {
  return cancelPipelineImpl(projectId, abortTask)
}

// ─── Pipeline Status (re-exported from pipelineExecutor) ────────────────────

export function getPipelineStatus(projectId) {
  return getPipelineStatusImpl(projectId)
}

export function getPipelineRuns(projectId) {
  return getPipelineRunsImpl(projectId)
}

export async function recoverRunningPipelines() {
  return recoverRunningPipelinesImpl()
}

// ─── Helpers ────────────────────────────────────────────────────────────────

async function checkHistoryForCompletion(sessionKey) {
  try {
    const history = await getChatHistory(sessionKey, 200)
    const messages = history?.messages || history || []
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i]
      if (msg.role !== 'assistant') continue
      const blocks = Array.isArray(msg.content) ? msg.content : []
      const fullText = blocks
        .filter(b => b?.type === 'text' && typeof b.text === 'string')
        .map(b => b.text)
        .join('\n')
      if (fullText.includes(TASK_COMPLETE_MARKER)) {
        return fullText.replace(TASK_COMPLETE_MARKER, '').trim()
      }
    }
  } catch (err) {
    console.warn(`[TaskRunner] History check failed: ${err.message}`)
  }
  return null
}

async function saveRecoveryFile(projectId, taskId, content) {
  try {
    const { writeFile, mkdir } = await import('node:fs/promises')
    const project = projectRepo.findById(projectId)
    if (!project?.slug) return

    const recoveryDir = join(homedir(), '.openclaw', 'workspace', 'projects', project.slug, '.recovery')
    await mkdir(recoveryDir, { recursive: true })
    await writeFile(join(recoveryDir, `task-${taskId}.txt`), content, 'utf-8')
    console.log(`[TaskRunner] Recovery file saved: ${recoveryDir}/task-${taskId}.txt`)
  } catch (err) {
    console.error(`[TaskRunner] Failed to save recovery file: ${err.message}`)
  }
}

// ─── Validation (exported for routes) ───────────────────────────────────────

export function validateTaskRun(taskId) {
  const task = getTask(taskId)
  if (!task) return { ok: false, status: 404, error: 'Task not found' }
  const runningPipeline = pipelineRepo.findRunningByProjectId(task.project_id)
  if (runningPipeline) return { ok: false, status: 409, error: 'A pipeline is already running for this project' }
  const activeTask = taskRepo.findActiveByProject(task.project_id)
  if (activeTask) return { ok: false, status: 409, error: `Task "${activeTask.title}" is already in progress` }
  if (task.status !== 'queued') return { ok: false, status: 409, error: `Task is in '${task.status}' status, not queued` }
  // Complex preceding-task check — unique query, kept as raw SQL
  const db = getDb()
  const precedingIncomplete = db.prepare(`
    SELECT t.id, t.title, t.status FROM tasks t
    WHERE t.project_id = ? AND t.stage = ? AND t.sort_order < (
      SELECT sort_order FROM tasks WHERE id = ?
    ) AND t.status NOT IN ('done', 'skipped')
    ORDER BY t.sort_order LIMIT 1
  `).get(task.project_id, task.stage, taskId)
  if (precedingIncomplete) {
    return { ok: false, status: 409, error: `Cannot run: preceding task "${precedingIncomplete.title}" is ${precedingIncomplete.status} (must be approved first)` }
  }
  return { ok: true, task }
}

export function validatePipelineStart(projectId) {
  const existingPipeline = pipelineRepo.findRunningByProjectId(projectId)
  if (existingPipeline) return { ok: false, status: 409, error: 'A pipeline is already running for this project' }
  const activeTask = taskRepo.findActiveByProject(projectId)
  if (activeTask) return { ok: false, status: 409, error: `Task "${activeTask.title}" is already in progress` }
  return { ok: true }
}
