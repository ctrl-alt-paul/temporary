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
import { join } from 'node:path'
import { randomUUID } from 'crypto'
import { sendAndStream, getGatewayConfig } from './gatewayHttpClient.js'
import { setSessionLabel, getChatHistory, abortChat } from './gatewayWsUtil.js'
import { buildTaskPrompt, buildCliTaskPrompt, createDeliverable, calculateCost, processEngineeringCompletion } from './orchestratorService.js'
import { validateDeliverable } from './validationService.js'
import { transitionTask, getTask, startTask } from './taskService.js'
import { isAutoApproval, getWireframeMode, isWireframeTask, getBuildEngine, resolveStageEngine, resolveStageModel, getExecutionSettings } from './stageSettingsService.js'
import { processQaCompletion, validateQaReport } from './qaBugRoutingService.js'
import { directAdvance } from './gateService.js'
import { getEffectiveEngine, getEffectiveModel, spawnCliEngine, writeCliSystemPrompt, writeCursorTaskRules, cleanupCliFiles, checkEngineAvailability, checkEngineAuth } from './cliEngineService.js'
import { discardChanges, getGitDiffSummary, getHeadHash, findBaselineHash, ensureCursorGitignore } from '../utils/git.js'
import { runProjectTests } from '../utils/testRunner.js'
import { getTranscriptPath, readTranscript } from './transcriptService.js'
import { createSseClientManager } from '../utils/sse.js'
import { MAX_VALIDATION_ATTEMPTS } from '../config.js'
import { runCliEngineeringTask, runCliGenericTask } from './cliTaskRunner.js'
import { executePipeline, cancelPipeline as cancelPipelineImpl, getPipelineStatus as getPipelineStatusImpl, recoverRunningPipelines as recoverRunningPipelinesImpl, getPipelineRuns as getPipelineRunsImpl, initPipelineExecutor, STAGE_ORDER } from './pipelineExecutor.js'

// ─── Constants ──────────────────────────────────────────────────────────────

const TASK_COMPLETE_MARKER = '<!--TASK_COMPLETE-->'
const STALL_CHECK_INTERVAL_MS = 2 * 60 * 1000
const STALL_THRESHOLD_MS = 5 * 60 * 1000
const MAX_NUDGES = 2
const TASK_TIMEOUT_MS = 30 * 60 * 1000
const INTER_TASK_DELAY_MS = 1000
const STAGE_EMOJIS = { spec: '📐', design: '🎨', build: '🔨', test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈' }

const NUDGE_PROMPT = 'Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with <!--TASK_COMPLETE--> on its own line.'

// ─── State ──────────────────────────────────────────────────────────────────

const activeAbortControllers = new Map()

/** Set status_reason on a task (visible in UI). */
function setTaskStatusReason(taskId, reason) {
  const db = getDb()
  db.prepare("UPDATE tasks SET status_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, taskId)
}

/** Clear status_reason when task starts. */
function clearTaskStatusReason(taskId) {
  const db = getDb()
  db.prepare("UPDATE tasks SET status_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(taskId)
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

  const db = getDb()
  const run = db.prepare("SELECT id, log_json FROM pipeline_runs WHERE project_id = ? AND status IN ('running', 'paused')").get(projectId)
  if (run) {
    const log = JSON.parse(run.log_json || '[]')
    log.push(entry)
    db.prepare("UPDATE pipeline_runs SET log_json = ?, updated_at = datetime('now') WHERE id = ?")
      .run(JSON.stringify(log), run.id)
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

function extractFilePaths(text) {
  const regex = /(?:docs|src|tests|scripts|public|assets|server|lib|config)\/[\w\-./]+\.(?:md|ts|tsx|js|jsx|json|css|html|sql|yaml|yml|toml|env)/g
  const paths = []
  let match
  while ((match = regex.exec(text)) !== null) {
    if (!paths.includes(match[0])) paths.push(match[0])
  }
  return paths
}

// ─── Attempt Tracking ───────────────────────────────────────────────────────

function recordAttemptStart(taskId, attempt, sessionKey, model) {
  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status)
    VALUES (?, ?, ?, ?, ?, 'running')
  `).run(id, taskId, attempt, sessionKey, model)
  return id
}

function recordAttemptEnd(attemptId, usage, model, status = 'completed') {
  const db = getDb()
  const cost = calculateCost(model, usage.prompt_tokens, usage.completion_tokens)
  db.prepare(`
    UPDATE task_run_attempts
    SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, completed_at = datetime('now')
    WHERE id = ?
  `).run(usage.prompt_tokens, usage.completion_tokens, cost, status, attemptId)
}

function getCumulativeUsage(taskId) {
  const db = getDb()
  return db.prepare(`
    SELECT COALESCE(SUM(tokens_input), 0) as total_input,
           COALESCE(SUM(tokens_output), 0) as total_output,
           COALESCE(SUM(cost_usd), 0) as total_cost,
           COUNT(*) as attempt_count
    FROM task_run_attempts WHERE task_id = ?
  `).get(taskId)
}

// ─── Core: Send Prompt with Stall Detection ─────────────────────────────────

async function sendWithStallDetection(sessionKey, prompt, model, abortController, timeoutMs = TASK_TIMEOUT_MS, onActivity = null) {
  let totalUsage = { prompt_tokens: 0, completion_tokens: 0 }
  let nudgeCount = 0

  const timeoutHandle = setTimeout(() => {
    if (!abortController.signal.aborted) {
      console.log(`[TaskRunner] Task timed out after ${timeoutMs / 60000} minutes`)
      abortController.abort()
    }
  }, timeoutMs)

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
    clearTimeout(timeoutHandle)
  }
}

// ─── Core: Run Single Task ──────────────────────────────────────────────────

export async function runTask(taskId, options = {}) {
  const db = getDb()
  const task = getTask(taskId)
  if (!task) throw new Error('Task not found')

  const projectId = task.project_id
  const runningPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (runningPipeline) throw new Error('A pipeline is already running for this project')

  startTask(taskId)
  clearTaskStatusReason(taskId)

  db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(taskId)

  const abortController = new AbortController()
  activeAbortControllers.set(taskId, abortController)

  try {
    await executeTask(taskId, projectId, abortController)
  } finally {
    activeAbortControllers.delete(taskId)
  }

  // Auto-Retry
  if (!options._isRetry) {
    const execSettings = getExecutionSettings(projectId)
    if (execSettings.auto_retry_enabled) {
      const updatedTask = getTask(taskId)
      if (updatedTask?.status === 'blocked') {
        const currentAttempts = db.prepare(
          'SELECT COUNT(DISTINCT CASE WHEN session_key NOT LIKE ? THEN 1 END) as fresh_cycles FROM task_run_attempts WHERE task_id = ?'
        ).get('%resume%', taskId)
        const freshCycles = Math.ceil((currentAttempts?.fresh_cycles || 1))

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
            await runTask(taskId, { _isRetry: true })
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
 */
function executeTask(taskId, projectId, abortController) {
  const db = getDb()
  const task = getTask(taskId)

  const execSettings = getExecutionSettings(projectId)
  let timeoutHandle = null
  let activityTimeoutMs = null

  const resetTimeout = () => {
    if (timeoutHandle) clearTimeout(timeoutHandle)
    if (!activityTimeoutMs || abortController.signal.aborted) return
    timeoutHandle = setTimeout(() => {
      if (!abortController.signal.aborted) {
        console.log(`[TaskRunner] Activity timeout fired: ${execSettings.timeout_minutes}m for task ${taskId}`)
        setTaskStatusReason(taskId, `Task timed out after ${execSettings.timeout_minutes}m with no activity`)
        abortController.abort()
      }
    }, activityTimeoutMs)
  }

  if (execSettings.timeout_enabled) {
    activityTimeoutMs = execSettings.timeout_minutes * 60 * 1000
    resetTimeout()
  }

  abortController._resetTimeout = execSettings.timeout_enabled ? resetTimeout : null

  return (async () => {
    try {
      await executeTaskInner(taskId, projectId, abortController)
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle)
    }
  })()
}

/**
 * Inner task execution — contains the actual routing logic.
 */
async function executeTaskInner(taskId, projectId, abortController) {
  const db = getDb()
  const task = getTask(taskId)

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const stageEngineOverride = resolveStageEngine(projectId, task.stage, task.engine_override)
  const engine = getEffectiveEngine(project, task, stageEngineOverride !== task.engine_override ? stageEngineOverride : null)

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
    if (abortController._resetTimeout) abortController._resetTimeout()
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
  const db = getDb()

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

    const { text, usage, error } = await sendWithStallDetection(sessionKey, currentPrompt, model, abortController, TASK_TIMEOUT_MS, onOcActivity)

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
      const feedback = [
        '## Deliverable Validation Failed\n',
        ...failedChecks.map(c => `✗ **${c.name.replace(/_/g, ' ')}**: ${c.detail}`),
        '\n**Fix the issues above and try again. Follow the playbook output rules exactly.**',
      ].join('\n')

      emitProgress(projectId, 'task_validation_failed', {
        taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
        feedback: failedChecks.map(c => c.detail).join('; ').slice(0, 200),
      })

      currentPrompt = feedback
      db.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)
      continue
    }

    if (!validation.passed) {
      console.warn(`[TaskRunner] Deliverable validation failed after ${attempt} attempts for task ${taskId} — capturing anyway`)
    }

    await captureDeliverable(taskId, projectId, responseText, sessionKey, model)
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

    const { text, usage, error } = await sendWithStallDetection(sessionKey, prompt, model, abortController, TASK_TIMEOUT_MS, onOcActivity)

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
    const filePaths = extractFilePaths(cleanResponse)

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

    const dbInner = getDb()
    dbInner.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)

    emitProgress(projectId, 'task_validating', { taskId, attempt })

    let validationResult
    try {
      validationResult = await processEngineeringCompletion(projectId, taskId)
    } catch (err) {
      console.error(`[TaskRunner] Validation error: ${err.message}`)
      emitProgress(projectId, 'task_failed', { taskId, error: `Validation error: ${err.message}` })
      return
    }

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
      return
    }

    if (validationResult.blocked || attempt >= MAX_VALIDATION_ATTEMPTS) {
      const cumFinal = getCumulativeUsage(taskId)
      emitProgress(projectId, 'task_blocked', {
        taskId, reason: `Validation failed ${attempt} time(s)`, attempt,
        totalCost: cumFinal.total_cost,
      })
      return
    }

    validationFeedback = validationResult.feedback
    emitProgress(projectId, 'task_validation_failed', {
      taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
      feedback: typeof validationFeedback === 'string' ? validationFeedback.slice(0, 200) : 'Validation failed',
    })

    const db = getDb()
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(taskId)
    db.prepare("UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(taskId)
  }
}

// ─── OC Gateway: QA Task ────────────────────────────────────────────────────

async function runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity = null) {
  let currentPrompt = prompt
  const db = getDb()

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const task = db.prepare('SELECT qa_round FROM tasks WHERE id = ?').get(taskId)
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

    const { text, usage, error } = await sendWithStallDetection(sessionKey, currentPrompt, model, abortController, TASK_TIMEOUT_MS, onOcActivity)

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
        db.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)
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
      db.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)
      continue
    }

    if (!qaValidation.valid) {
      console.warn(`[TaskRunner] QA report validation failed after ${attempt} attempts for task ${taskId} — capturing anyway`)
    }

    await captureDeliverable(taskId, projectId, responseText, sessionKey, model)
    return
  }
}

// ─── Deliverable Capture ────────────────────────────────────────────────────

async function captureDeliverable(taskId, projectId, text, sessionKey, model) {
  const cleanResponse = text.replace(TASK_COMPLETE_MARKER, '').trim()
  const cumulative = getCumulativeUsage(taskId)
  const filePaths = extractFilePaths(cleanResponse)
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

export async function runPipeline(projectId, fromStage, options = {}) {
  const db = getDb()

  const existingPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (existingPipeline) throw new Error('A pipeline is already running for this project')

  const activeTask = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get(projectId)
  if (activeTask) throw new Error(`Task "${activeTask.title}" is already in progress`)

  const startIdx = STAGE_ORDER.indexOf(fromStage)
  if (startIdx < 0) throw new Error(`Invalid stage: ${fromStage}`)

  const pipelineId = randomUUID()
  db.prepare(`
    INSERT INTO pipeline_runs (id, project_id, status, from_stage, current_stage, log_json, started_at, updated_at)
    VALUES (?, ?, 'running', ?, ?, '[]', datetime('now'), datetime('now'))
  `).run(pipelineId, projectId, fromStage, fromStage)

  emitProgress(projectId, 'pipeline_started', { projectId, fromStage })

  const abortController = new AbortController()
  activeAbortControllers.set(`pipeline:${projectId}`, abortController)

  try {
    await executePipeline(pipelineId, projectId, startIdx, abortController)
  } finally {
    activeAbortControllers.delete(`pipeline:${projectId}`)
  }
}

// ─── Abort / Cancel ─────────────────────────────────────────────────────────

export async function abortTask(taskId) {
  const controller = activeAbortControllers.get(taskId)
  if (controller) controller.abort()

  const db = getDb()
  const task = getTask(taskId)
  if (task?.status === 'in_progress' || task?.status === 'validating') {
    const lastAttempt = db.prepare(
      'SELECT session_key FROM task_run_attempts WHERE task_id = ? ORDER BY attempt DESC LIMIT 1'
    ).get(taskId)
    const isCliTask = lastAttempt?.session_key?.startsWith('cli:')

    if (isCliTask) {
      const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(task.project_id)
      if (project?.path) {
        const projectPath = project.path.startsWith('/') ? project.path : join(homedir(), '.openclaw/workspace/projects', project.path)
        console.log(`[TaskRunner] Discarding CLI changes for cancelled task ${taskId}`)
        try {
          const baseline = await findBaselineHash(projectPath)
          await discardChanges(projectPath, baseline)
        } catch (err) {
          console.warn(`[TaskRunner] Failed to discard changes: ${err.message}`)
          try { await discardChanges(projectPath) } catch {}
        }
      }
    } else if (lastAttempt?.session_key) {
      try { await abortChat(lastAttempt.session_key, '') } catch (err) {
        console.warn(`[TaskRunner] WS abort failed: ${err.message}`)
      }
    }

    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(taskId)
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
    const db = getDb()
    const project = db.prepare('SELECT slug FROM projects WHERE id = ?').get(projectId)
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
  const db = getDb()
  const task = getTask(taskId)
  if (!task) return { ok: false, status: 404, error: 'Task not found' }
  const runningPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(task.project_id)
  if (runningPipeline) return { ok: false, status: 409, error: 'A pipeline is already running for this project' }
  const activeTask = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get(task.project_id)
  if (activeTask) return { ok: false, status: 409, error: `Task "${activeTask.title}" is already in progress` }
  if (task.status !== 'queued') return { ok: false, status: 409, error: `Task is in '${task.status}' status, not queued` }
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
  const db = getDb()
  const existingPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (existingPipeline) return { ok: false, status: 409, error: 'A pipeline is already running for this project' }
  const activeTask = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get(projectId)
  if (activeTask) return { ok: false, status: 409, error: `Task "${activeTask.title}" is already in progress` }
  return { ok: true }
}
