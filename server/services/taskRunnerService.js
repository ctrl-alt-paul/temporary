/**
 * Task Runner Service — server-side task and pipeline execution.
 * Replaces 4 browser-side implementations with a single backend flow.
 *
 * Key responsibilities:
 * - Execute single tasks via gateway HTTP API
 * - Execute full pipelines (sequential stages + tasks)
 * - Stall detection + nudging
 * - Engineering validation loop (automatic retry)
 * - Per-attempt token tracking (task_run_attempts)
 * - SSE progress events to frontend
 * - Restart recovery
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
import { createStageBranch, findActiveStageBranch } from './githubService.js'
import { ingestManualWorkFile, checkUncommittedChanges } from './manualWorkService.js'
import { getEffectiveEngine, getEffectiveModel, spawnCliEngine, writeCliSystemPrompt, writeCursorTaskRules, cleanupCliFiles, ensureCursorGitignore, runProjectTests, discardChanges, getGitDiffSummary, getHeadHash, findBaselineHash, checkEngineAvailability, checkEngineAuth, getTranscriptPath, readTranscript } from './cliEngineService.js'
import { createSseClientManager } from '../utils/sse.js'

// ─── Constants ──────────────────────────────────────────────────────────────

const TASK_COMPLETE_MARKER = '<!--TASK_COMPLETE-->'
const STALL_CHECK_INTERVAL_MS = 2 * 60 * 1000   // Check every 2 min
const STALL_THRESHOLD_MS = 5 * 60 * 1000         // 5 min no data = stalled
const MAX_NUDGES = 2
const TASK_TIMEOUT_MS = 30 * 60 * 1000           // 30 min hard timeout
const MAX_VALIDATION_ATTEMPTS = 3
const INTER_TASK_DELAY_MS = 1000                  // 1s between pipeline tasks
const STAGE_ORDER = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
const STAGE_EMOJIS = { spec: '📐', design: '🎨', build: '🔨', test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈' }

const NUDGE_PROMPT = 'Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with <!--TASK_COMPLETE--> on its own line.'

// ─── State ──────────────────────────────────────────────────────────────────

// Active abort controllers keyed by taskId — allows abort from API endpoint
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

/**
 * Build a combined deliverable summary from multiple CLI attempts.
 * Shows initial work + validation fix in a structured format.
 */
function buildCombinedDeliverableSummary(taskId, engineLabel, initialResult, resumeResult, validationFeedback) {
  const db = getDb()
  const attempts = db.prepare(
    'SELECT attempt, cost_usd, tokens_output FROM task_run_attempts WHERE task_id = ? ORDER BY attempt'
  ).all(taskId)
  const totalCost = attempts.reduce((sum, a) => sum + (a.cost_usd || 0), 0)
  const totalTokens = attempts.reduce((sum, a) => sum + (a.tokens_output || 0), 0)

  const parts = []
  parts.push(`**Task complete** (${attempts.length} attempt${attempts.length > 1 ? 's' : ''}, $${totalCost.toFixed(4)}, ${totalTokens.toLocaleString()} output tokens)`)
  parts.push('')

  if (initialResult) {
    parts.push('### Initial Build')
    parts.push(initialResult)
    parts.push('')
  }

  if (validationFeedback && resumeResult) {
    parts.push('### Validation Fix')
    parts.push(`**Issue:** ${validationFeedback.slice(0, 500)}`)
    parts.push('')
    parts.push(`**Fix:** ${resumeResult}`)
    parts.push('')
  }

  parts.push(`### Result`)
  parts.push(`Final validation passed via ${engineLabel}.`)

  return parts.join('\n')
}

// SSE client manager for pipeline progress events
const sseManager = createSseClientManager()

// ─── SSE Progress Events ────────────────────────────────────────────────────

/**
 * Emit a progress event to connected SSE clients and persist to pipeline log.
 */
function emitProgress(projectId, event, data) {
  const entry = { time: new Date().toISOString(), event, ...data }

  // Send to connected SSE clients
  const clientCount = sseManager.getClientCount(projectId)
  if (event === 'task_complete' || event === 'task_blocked' || event === 'task_started') {
    console.log(`[SSE] Emitting ${event} to ${clientCount} client(s) for project ${projectId}`)
  }
  sseManager.broadcast(projectId, event, data)

  // Persist to pipeline log if a pipeline is running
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
  const result = db.prepare(`
    SELECT COALESCE(SUM(tokens_input), 0) as total_input,
           COALESCE(SUM(tokens_output), 0) as total_output,
           COALESCE(SUM(cost_usd), 0) as total_cost,
           COUNT(*) as attempt_count
    FROM task_run_attempts WHERE task_id = ?
  `).get(taskId)
  return result
}

// ─── Core: Send Prompt with Stall Detection ─────────────────────────────────

/**
 * Send a prompt to the gateway and stream the response.
 * If the stream ends without TASK_COMPLETE, checks history and nudges (up to MAX_NUDGES).
 * Each nudge is a fresh HTTP request to the same session — the agent responds in a new stream.
 *
 * Returns combined text and cumulative usage from all requests (initial + nudges).
 *
 * @returns {Promise<{ text: string, usage: object, error: string|null }>}
 */
async function sendWithStallDetection(sessionKey, prompt, model, abortController, timeoutMs = TASK_TIMEOUT_MS, onActivity = null) {
  let totalUsage = { prompt_tokens: 0, completion_tokens: 0 }
  let nudgeCount = 0

  // Hard timeout for the entire send+nudge sequence
  const timeoutHandle = setTimeout(() => {
    if (!abortController.signal.aborted) {
      console.log(`[TaskRunner] Task timed out after ${timeoutMs / 60000} minutes`)
      abortController.abort()
    }
  }, timeoutMs)

  try {
    // Initial send
    const result = await sendAndStream(sessionKey, prompt, {
      model,
      signal: abortController.signal,
      onDelta: onActivity ? () => onActivity() : undefined,
    })

    totalUsage.prompt_tokens += result.usage.prompt_tokens
    totalUsage.completion_tokens += result.usage.completion_tokens

    if (result.error) return { text: result.text, usage: totalUsage, error: result.error }

    // Check if response contains TASK_COMPLETE
    if (result.text.includes(TASK_COMPLETE_MARKER)) {
      return { text: result.text, usage: totalUsage, error: null }
    }

    // Stream ended without TASK_COMPLETE — check history first (agent may have completed via tool use)
    const historyText = await checkHistoryForCompletion(sessionKey)
    if (historyText) {
      return { text: historyText, usage: totalUsage, error: null }
    }

    // Not in history either — nudge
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

      // Check history again after nudge
      const historyAfterNudge = await checkHistoryForCompletion(sessionKey)
      if (historyAfterNudge) {
        return { text: historyAfterNudge, usage: totalUsage, error: null }
      }
    }

    // Exhausted nudges without TASK_COMPLETE — return what we have
    return { text: result.text, usage: totalUsage, error: null }
  } finally {
    clearTimeout(timeoutHandle)
  }
}

// ─── Core: Run Single Task ──────────────────────────────────────────────────

/**
 * Execute a single task server-side.
 * Handles prompt building, gateway streaming, deliverable creation,
 * and engineering validation loop.
 */
export async function runTask(taskId, options = {}) {
  const db = getDb()
  const task = getTask(taskId)
  if (!task) throw new Error('Task not found')

  // Guard: check no concurrent task or pipeline
  const projectId = task.project_id
  const runningPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (runningPipeline) throw new Error('A pipeline is already running for this project')

  // Use startTask which has its own concurrent guard + transition validation
  startTask(taskId)
  clearTaskStatusReason(taskId)

  // Clean stale attempts from previous failed runs so history starts fresh
  db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(taskId)

  const abortController = new AbortController()
  activeAbortControllers.set(taskId, abortController)

  try {
    await executeTask(taskId, projectId, abortController)
  } finally {
    activeAbortControllers.delete(taskId)
  }

  // ── Auto-Retry ──────────────────────────────────────────────────────
  // If task ended up blocked and auto-retry is enabled, reset + re-run.
  // Each retry is a full fresh cycle (new attempt + resume if applicable).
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

          // Reset task: clear deliverable, revert changes, back to queued
          try {
            const { resetTask } = await import('./taskResetService.js')
            await resetTask(taskId)
          } catch (err) {
            console.error(`[TaskRunner] Auto-retry reset failed: ${err.message}`)
            return
          }

          // Re-run with retry flag to prevent infinite recursion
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
 * Assumes task is already in_progress.
 *
 * Routing: resolves effective engine for the task's stage.
 * Any task type (spec, design, build, test, etc.) can use CLI engines if configured.
 */
async function executeTask(taskId, projectId, abortController) {
  const db = getDb()
  const task = getTask(taskId)

  // ── Configurable Activity-Based Timeout ────────────────────────────────
  // Resets on each activity event (delta, tool call, progress).
  // For Cursor (no streaming), falls back to elapsed time from task start.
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

  // Store resetTimeout on the controller so inner functions can call it
  abortController._resetTimeout = execSettings.timeout_enabled ? resetTimeout : null

  try {
    await executeTaskInner(taskId, projectId, abortController)
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
  }
}

/**
 * Inner task execution — contains the actual routing logic.
 * Wrapped by executeTask which adds configurable timeout.
 */
async function executeTaskInner(taskId, projectId, abortController) {
  const db = getDb()
  const task = getTask(taskId)

  // ── Engine Resolution (all task types) ────────────────────────────────
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const stageEngineOverride = resolveStageEngine(projectId, task.stage, task.engine_override)
  const engine = getEffectiveEngine(project, task, stageEngineOverride !== task.engine_override ? stageEngineOverride : null)

  const isEngineeringBuild = task.department_id === 'engineering' && task.stage === 'build'
  const isQaTask = task.department_id === 'qa'

  if (engine !== 'openclaw') {
    // CLI Engine path — uses child_process.spawn, not OC gateway
    const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
    console.log(`[TaskRunner] Routing task ${taskId} (${task.stage}/${task.department_id}) to CLI engine: ${engine}`)
    const cliSessionKey = `cli:${engine}:${taskId}:1`
    emitProgress(projectId, 'task_started', {
      taskId, title: task.title, stage: task.stage, engine,
      sessionKey: cliSessionKey,
      message: `Running via ${engineLabel}`,
    })
    if (isEngineeringBuild) {
      await runCliEngineeringTask(engine, taskId, projectId, abortController)
    } else {
      await runCliGenericTask(engine, taskId, projectId, abortController)
    }
    return
  }

  // ── Standard OC Gateway Path ──────────────────────────────────────────
  const promptData = buildTaskPrompt(taskId)
  const { prompt, sessionKey, model, isEngineering } = promptData

  console.log(`[TaskRunner] Routing task ${taskId} (${task.stage}/${task.department_id}) to OC gateway — model: ${model || '(gateway default)'}, session: ${sessionKey}`)

  // Extract short run ID from session key for unique label (gateway enforces label uniqueness)
  const runId = sessionKey.match(/:run-([^:]+)$/)?.[1] || sessionKey.slice(-8)
  const emoji = STAGE_EMOJIS[task.stage] || '📋'
  const label = `${emoji} ${task.title} [${runId}]`

  emitProgress(projectId, 'task_started', {
    taskId, title: task.title, stage: task.stage, sessionKey,
    message: 'Running via OpenClaw',
  })

  // Set session label (fire and forget — must be after first message creates session)
  const labelPromise = (async () => {
    await new Promise(r => setTimeout(r, 2000))
    try {
      await setSessionLabel(sessionKey, label)
    } catch (err) {
      console.warn(`[TaskRunner] Failed to set session label: ${err.message}`)
    }
  })()

  // OC Gateway activity callback — resets timeout and emits progress (throttled)
  let lastOcProgressEmit = 0
  const OC_PROGRESS_THROTTLE_MS = 10_000
  const onOcActivity = () => {
    // Reset timeout on any activity
    if (abortController._resetTimeout) abortController._resetTimeout()
    // Throttled progress emit
    const now = Date.now()
    if (now - lastOcProgressEmit > OC_PROGRESS_THROTTLE_MS) {
      lastOcProgressEmit = now
      emitProgress(projectId, 'task_progress', { taskId, message: 'Agent working...' })
    }
  }

  // Determine OC task runner path
  if (isEngineeringBuild) {
    await runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity)
  } else if (isQaTask) {
    await runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity)
  } else {
    await runStandardTask(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity)
  }

  // Wait for label to finish (best effort)
  await labelPromise.catch(() => {})
}

/**
 * Standard (non-engineering) task execution with deliverable validation.
 * Validates output (TASK_PLAN for spec, files on disk for design/QA/ops, URL for launch).
 * Retries up to MAX_VALIDATION_ATTEMPTS if validation fails.
 */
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

    // Get the response text (from stream or history fallback)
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

    // Run deliverable validation (content checks per stage/department)
    const validation = await validateDeliverable(projectId, taskId, cleanResponse)

    if (!validation.passed && attempt < MAX_VALIDATION_ATTEMPTS) {
      // Validation failed — send feedback and retry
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
      // Sync validation_attempts for accurate logging
      db.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)
      continue
    }

    // Validation passed (or max attempts reached — capture what we have)
    if (!validation.passed) {
      console.warn(`[TaskRunner] Deliverable validation failed after ${attempt} attempts for task ${taskId} — capturing anyway`)
    }

    await captureDeliverable(taskId, projectId, responseText, sessionKey, model)
    return
  }
}

/**
 * Engineering task with automatic validation retry loop.
 */
async function runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, initialPrompt, abortController, onOcActivity = null) {
  let validationFeedback = null

  for (let attempt = 1; attempt <= MAX_VALIDATION_ATTEMPTS; attempt++) {
    if (abortController.signal.aborted) {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    // First attempt uses the prompt from executeTask (already built).
    // Subsequent attempts send the validation feedback to the same session.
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

    // Check for TASK_COMPLETE marker
    let responseText = text
    if (!text.includes(TASK_COMPLETE_MARKER)) {
      const historyText = await checkHistoryForCompletion(sessionKey)
      if (!historyText) {
        if (attempt >= MAX_VALIDATION_ATTEMPTS) {
          transitionTask(taskId, 'blocked')
          emitProgress(projectId, 'task_blocked', { taskId, reason: 'No completion marker after all attempts' })
          return
        }
        // Treat as failure and let validation catch it
        validationFeedback = 'Your previous response did not include the <!--TASK_COMPLETE--> marker. Please complete the task and end with the marker.'
        continue
      }
      responseText = historyText
    }

    // Clean the response
    const cleanResponse = responseText.replace(TASK_COMPLETE_MARKER, '').trim()

    // Create deliverable with cumulative tokens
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
      // Deliverable creation failed — save raw response for recovery, mark task blocked
      console.error(`[TaskRunner] Deliverable creation failed: ${err.message}`)
      await saveRecoveryFile(projectId, taskId, cleanResponse)
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
      return
    }

    // Sync validation_attempts with our loop counter so processEngineeringCompletion
    // logs the correct attempt number and makes the right blocked/retry decision.
    const dbInner = getDb()
    dbInner.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)

    // Run validation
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

    // Validation failed, retries remaining
    validationFeedback = validationResult.feedback
    emitProgress(projectId, 'task_validation_failed', {
      taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
      feedback: typeof validationFeedback === 'string' ? validationFeedback.slice(0, 200) : 'Validation failed',
    })

    // Delete the failed deliverable so next attempt can create a new one
    // (createDeliverable throws on duplicate task_id)
    const db = getDb()
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(taskId)

    // Reset task status to in_progress for next attempt
    // (processEngineeringCompletion may have changed it)
    db.prepare("UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(taskId)
  }
}

/**
 * QA task with report validation and targeted retry nudges.
 * Mirrors the engineering validation loop but validates the disk report file.
 *
 * Validation checks (up to MAX_VALIDATION_ATTEMPTS = 3):
 * A) Recommendation line is valid
 * B) BUG_FIXES block present + valid when fix_required or block
 *
 * On failure: sends specific feedback to the agent in the same session.
 * Agent rewrites the report file and responds with TASK_COMPLETE again.
 */
/**
 * CLI Engine engineering task — uses Claude Code or Cursor CLI instead of OC gateway.
 * Fresh child_process.spawn per attempt; no OC sessions involved.
 * Git checkout on retry to discard failed changes.
 */
async function runCliEngineeringTask(engine, taskId, projectId, abortController) {
  const db = getDb()

  console.log(`[CliTask] Starting ${engine} task ${taskId} for project ${projectId}`)

  // Pre-flight checks
  const availability = await checkEngineAvailability(engine)
  console.log(`[CliTask] Engine availability: ${JSON.stringify(availability)}`)
  if (!availability.available) {
    console.log(`[CliTask] BLOCKED — engine not available: ${availability.reason}`)
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, availability.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: availability.reason })
    return
  }

  const auth = await checkEngineAuth(engine)
  console.log(`[CliTask] Engine auth: ${JSON.stringify(auth)}`)
  if (!auth.authenticated) {
    console.log(`[CliTask] BLOCKED — engine not authenticated: ${auth.reason}`)
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, auth.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: auth.reason })
    return
  }

  // Build prompt (no side effects — no validation_attempts increment, no session key)
  const promptData = buildCliTaskPrompt(taskId)
  const { prompt, projectPath, taskType } = promptData

  const task = getTask(taskId)
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const stageModel = resolveStageModel(projectId, task.stage, task.model_override)
  const model = getEffectiveModel(engine, task, stageModel)

  const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
  const modelLabel = model || 'default'

  console.log(`[CliTask] Engine: ${engineLabel}, Model: ${modelLabel}, Path: ${projectPath}`)

  // Ensure Cursor gitignore for task.mdc
  if (engine === 'cursor') {
    ensureCursorGitignore(projectPath)
  }

  // Get timeout from runtime_config or use default
  let runtimeConfig = {}
  try { runtimeConfig = JSON.parse(project?.runtime_config || '{}') } catch {}
  const timeout = (runtimeConfig.cli_timeout_ms) || 600_000

  // Record baseline HEAD hash before CLI runs — used to detect changes including commits
  const baselineHash = await getHeadHash(projectPath)
  console.log(`[CliTask] Baseline HEAD: ${baselineHash?.slice(0, 7) || 'none'}`)

  for (let attempt = 1; attempt <= MAX_VALIDATION_ATTEMPTS; attempt++) {
    if (abortController.signal.aborted) {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    // On retry: discard failed changes to restore clean state
    if (attempt > 1) {
      emitProgress(projectId, 'task_progress', {
        taskId, message: `Discarding failed changes and retrying (${attempt}/${MAX_VALIDATION_ATTEMPTS})...`,
      })
      await discardChanges(projectPath, baselineHash)
    }

    // Write system prompt / rules file (engine-specific)
    let systemPromptFile = null
    if (engine === 'claude-code') {
      systemPromptFile = writeCliSystemPrompt(taskId, prompt)
    } else if (engine === 'cursor') {
      writeCursorTaskRules(projectPath, prompt)
    }

    // Build CLI task prompt (short trigger for Cursor, full prompt for Claude Code)
    const cliPrompt = engine === 'cursor'
      ? `Execute the engineering task as described in .cursor/rules/task.mdc. Read the rules file first, then complete all work.`
      : `Execute the task described in the system prompt. Complete all work, run tests, and verify everything works.`

    const attemptId = recordAttemptStart(taskId, attempt, `cli:${engine}:${taskId}:${attempt}`, model || engineLabel)

    emitProgress(projectId, 'task_progress', {
      taskId,
      message: attempt === 1
        ? `Running via ${engineLabel}${model ? ` [${modelLabel}]` : ''}...`
        : `Retry ${attempt}/${MAX_VALIDATION_ATTEMPTS} via ${engineLabel}...`,
    })

    // Spawn CLI engine
    const result = await spawnCliEngine(engine, {
      projectPath,
      prompt: cliPrompt,
      systemPromptFile,
      model,
      timeout,
      abortController,
      taskId,
      attempt,
      onProgress: (type, message) => {
        if (abortController._resetTimeout) abortController._resetTimeout()
        emitProgress(projectId, 'task_progress', { taskId, message })
      },
      onEvent: (event) => {
        if (abortController._resetTimeout) abortController._resetTimeout()
        // Live progress from stream-json events
        if (event.type === 'assistant' && event.message?.content) {
          for (const block of event.message.content) {
            if (block.type === 'tool_use') {
              const toolName = block.name || 'tool'
              const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
              emitProgress(projectId, 'task_progress', { taskId, message: `🔧 ${toolName}: ${String(input).slice(0, 80)}` })
            }
          }
        }
      },
    })

    console.log(`[CliTask] CLI result — error: ${result.error || 'none'}, timedOut: ${result.timedOut}, rateLimit: ${result.isRateLimit}, cost: ${result.cost}, resultLen: ${(result.result || '').length}`)

    // Clean up temp files immediately
    cleanupCliFiles(engine, taskId, projectPath)

    // Record usage
    const usage = {
      prompt_tokens: result.usage?.tokens_input || 0,
      completion_tokens: result.usage?.tokens_output || 0,
    }
    const cost = result.cost ?? calculateCost(model, usage.prompt_tokens, usage.completion_tokens)

    // Update attempt record with real data
    const dbInner = getDb()
    dbInner.prepare(`
      UPDATE task_run_attempts
      SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, result_text = ?, completed_at = datetime('now')
      WHERE id = ?
    `).run(usage.prompt_tokens, usage.completion_tokens, cost, result.error ? 'failed' : 'completed', result.result || null, attemptId)

    // Store transcript summary
    if (result.transcriptSummary) {
      dbInner.prepare("UPDATE task_run_attempts SET transcript_summary = ? WHERE id = ?")
        .run(result.transcriptSummary, attemptId)
    }

    // Handle abort
    if (result.error === 'Aborted') {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    // Handle rate limit
    if (result.isRateLimit) {
      transitionTask(taskId, 'queued')
      setTaskStatusReason(taskId, `Rate limit reached on ${engineLabel}`)
      emitProgress(projectId, 'task_blocked', {
        taskId,
        reason: `Rate limit reached on ${engineLabel}. Switch engine in Stage Settings or wait for reset.`,
        isRateLimit: true,
      })
      return
    }

    // Handle auth error
    if (result.error && (result.error.includes('not authenticated') || result.error.includes('Re-authenticate'))) {
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, result.error)
      emitProgress(projectId, 'task_blocked', { taskId, reason: result.error })
      return
    }

    // Handle timeout with partial work detection
    if (result.timedOut) {
      const diff = await getGitDiffSummary(projectPath, baselineHash)
      if (diff) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `Engine timed out but found partial work — validating...`,
        })
        // Fall through to validation below
      } else if (attempt < MAX_VALIDATION_ATTEMPTS) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `Engine timed out with no changes — retrying...`,
        })
        continue
      } else {
        await discardChanges(projectPath)
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Engine timed out ${MAX_VALIDATION_ATTEMPTS} times with no output`)
        emitProgress(projectId, 'task_blocked', { taskId, reason: `Engine timed out ${MAX_VALIDATION_ATTEMPTS} times with no output` })
        return
      }
    }

    // Handle other errors
    if (result.error && !result.timedOut) {
      if (attempt < MAX_VALIDATION_ATTEMPTS) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `${engineLabel} error: ${result.error.slice(0, 100)} — retrying...`,
        })
        continue
      }
      await discardChanges(projectPath, baselineHash)
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, `${engineLabel} failed: ${result.error.slice(0, 200)}`)
      emitProgress(projectId, 'task_blocked', { taskId, reason: `${engineLabel} failed: ${result.error.slice(0, 200)}` })
      return
    }

    // Success path — check for file changes via git diff
    const diff = await getGitDiffSummary(projectPath, baselineHash)
    console.log(`[CliTask] Git diff check: ${diff ? 'changes found' : 'NO CHANGES'} — diff: ${(diff || '').slice(0, 200)}`)
    if (!diff && !result.timedOut) {
      // CLI returned success but made no file changes
      if (attempt < MAX_VALIDATION_ATTEMPTS) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `${engineLabel} completed but no file changes detected — retrying...`,
        })
        continue
      }
      await discardChanges(projectPath, baselineHash)
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, 'CLI engine completed without creating any files')
      emitProgress(projectId, 'task_blocked', { taskId, reason: 'CLI engine completed without creating any files' })
      return
    }

    console.log(`[CliTask] Changes detected — creating deliverable...`)
    // Create deliverable from CLI result text + cumulative usage
    const cumulative = getCumulativeUsage(taskId)
    try {
      createDeliverable({
        task_id: taskId,
        project_id: projectId,
        department_id: 'engineering',
        content: result.result || `[${engineLabel} task completed — see git diff for changes]`,
        summary: (result.result || '').slice(0, 200) || `Completed via ${engineLabel}`,
        model_used: model || engineLabel,
        session_key: `cli:${engine}:${taskId}:${attempt}`,
        tokens_input: cumulative.total_input,
        tokens_output: cumulative.total_output,
        cost_usd: cumulative.total_cost,
      })
    } catch (err) {
      console.error(`[TaskRunner] CLI deliverable creation failed: ${err.message}`)
      await saveRecoveryFile(projectId, taskId, result.result || '')
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
      return
    }

    // Sync validation_attempts for processEngineeringCompletion
    dbInner.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)

    // Run validation (same as OC path — git commit, test, etc.)
    console.log(`[CliTask] Running validation (attempt ${attempt})...`)
    emitProgress(projectId, 'task_validating', { taskId, attempt })

    let validationResult
    try {
      validationResult = await processEngineeringCompletion(projectId, taskId)
    } catch (err) {
      console.error(`[TaskRunner] CLI validation error: ${err.message}`)
      emitProgress(projectId, 'task_failed', { taskId, error: `Validation error: ${err.message}` })
      return
    }

    console.log(`[CliTask] Validation result: passed=${validationResult.passed}, blocked=${validationResult.blocked}`)
    if (validationResult.passed) {
      const cumFinal = getCumulativeUsage(taskId)
      emitProgress(projectId, 'task_validated', {
        taskId, commitHash: validationResult.commitResult?.hash, attempt,
        totalCost: cumFinal.total_cost, engine,
      })
      emitProgress(projectId, 'task_complete', {
        taskId, tokensInput: cumFinal.total_input, tokensOutput: cumFinal.total_output,
        costUsd: cumFinal.total_cost, attempts: attempt, engine,
      })
      return
    }

    if (validationResult.blocked || attempt >= MAX_VALIDATION_ATTEMPTS) {
      // Final failure — keep deliverable for CEO review, set reason
      const cumFinal = getCumulativeUsage(taskId)
      const reason = `Validation failed after ${attempt} attempt(s): ${typeof validationResult.feedback === 'string' ? validationResult.feedback.slice(0, 300) : 'see validation report'}`
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, reason)
      // Store validation result on the deliverable for review
      try {
        dbInner.prepare("UPDATE task_deliverables SET validation_json = ?, status = 'rejected' WHERE task_id = ? AND archived_at IS NULL")
          .run(JSON.stringify(validationResult.validationResult), taskId)
      } catch { /* deliverable may not exist */ }
      emitProgress(projectId, 'task_blocked', {
        taskId, reason, attempt, totalCost: cumFinal.total_cost, engine,
      })
      return
    }

    // Validation failed, retries remaining — resume CLI session with feedback
    const feedback = typeof validationResult.feedback === 'string' ? validationResult.feedback : 'Validation failed — please fix the issues and try again.'
    console.log(`[CliTask] Validation failed (attempt ${attempt}) — resuming session with feedback`)

    emitProgress(projectId, 'task_validation_failed', {
      taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
      feedback: feedback.slice(0, 200),
      engine,
    })

    // Resume the same CLI session — give it the feedback as the next prompt
    if (engine === 'claude-code' && result.sessionId) {
      const resumePrompt = `Validation failed. Fix these issues:\n\n${feedback}\n\nFix the problems and ensure all work is complete.`
      const resumeAttemptId = recordAttemptStart(taskId, attempt + 1, `cli:${engine}:${taskId}:${attempt + 1}`, model || engineLabel)

      emitProgress(projectId, 'task_progress', {
        taskId, message: `Resuming session with validation feedback (attempt ${attempt + 1})...`,
      })

      // Delete the failed deliverable to allow new one
      dbInner.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').run(taskId)
      dbInner.prepare("UPDATE tasks SET status = 'in_progress', validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt + 1, taskId)

      const resumeResult = await spawnCliEngine(engine, {
        projectPath,
        prompt: resumePrompt,
        model,
        timeout,
        abortController,
        taskId,
        attempt: attempt + 1,
        resumeSessionId: result.sessionId,
        onProgress: (type, message) => {
          emitProgress(projectId, 'task_progress', { taskId, message })
        },
        onEvent: (event) => {
          if (event.type === 'assistant' && event.message?.content) {
            for (const block of event.message.content) {
              if (block.type === 'tool_use') {
                const toolName = block.name || 'tool'
                const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
                emitProgress(projectId, 'task_progress', { taskId, message: `🔧 ${toolName}: ${String(input).slice(0, 80)}` })
              }
            }
          }
        },
      })

      console.log(`[CliTask] Resume result — error: ${resumeResult.error || 'none'}, cost: ${resumeResult.cost}`)

      // Update attempt record
      const resumeUsage = { prompt_tokens: resumeResult.usage?.tokens_input || 0, completion_tokens: resumeResult.usage?.tokens_output || 0 }
      const resumeCost = resumeResult.cost ?? calculateCost(model, resumeUsage.prompt_tokens, resumeUsage.completion_tokens)
      dbInner.prepare("UPDATE task_run_attempts SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, result_text = ?, completed_at = datetime('now') WHERE id = ?")
        .run(resumeUsage.prompt_tokens, resumeUsage.completion_tokens, resumeCost, resumeResult.error ? 'failed' : 'completed', resumeResult.result || null, resumeAttemptId)
      if (resumeResult.transcriptSummary) {
        dbInner.prepare("UPDATE task_run_attempts SET transcript_summary = ? WHERE id = ?").run(resumeResult.transcriptSummary, resumeAttemptId)
      }

      if (resumeResult.error === 'Aborted') {
        transitionTask(taskId, 'queued')
        emitProgress(projectId, 'task_cancelled', { taskId })
        return
      }

      if (resumeResult.error) {
        // Resume failed — revert and block
        await discardChanges(projectPath, baselineHash)
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Resume failed: ${resumeResult.error.slice(0, 200)}`)
        emitProgress(projectId, 'task_blocked', { taskId, reason: `Resume failed: ${resumeResult.error.slice(0, 200)}` })
        return
      }

      // Check for changes again
      const resumeDiff = await getGitDiffSummary(projectPath, baselineHash)
      if (!resumeDiff) {
        await discardChanges(projectPath, baselineHash)
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, 'No file changes after resume fix attempt')
        emitProgress(projectId, 'task_blocked', { taskId, reason: 'No file changes after resume fix attempt' })
        return
      }

      // Create new deliverable with combined summary from all attempts
      const cumResume = getCumulativeUsage(taskId)
      const combinedContent = buildCombinedDeliverableSummary(taskId, engineLabel, result.result, resumeResult.result, feedback)
      try {
        createDeliverable({
          task_id: taskId, project_id: projectId, department_id: 'engineering',
          content: combinedContent,
          summary: (combinedContent || '').slice(0, 200),
          model_used: model || engineLabel,
          session_key: `cli:${engine}:${taskId}:${attempt + 1}`,
          tokens_input: cumResume.total_input, tokens_output: cumResume.total_output,
          cost_usd: cumResume.total_cost,
        })
      } catch (err) {
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Deliverable creation failed: ${err.message}`)
        emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
        return
      }

      dbInner.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt + 1, taskId)

      console.log(`[CliTask] Running validation on resumed work (attempt ${attempt + 1})...`)
      emitProgress(projectId, 'task_validating', { taskId, attempt: attempt + 1 })

      let resumeValidation
      try {
        resumeValidation = await processEngineeringCompletion(projectId, taskId)
      } catch (err) {
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Validation error: ${err.message}`)
        emitProgress(projectId, 'task_failed', { taskId, error: `Validation error: ${err.message}` })
        return
      }

      console.log(`[CliTask] Resume validation: passed=${resumeValidation.passed}`)
      if (resumeValidation.passed) {
        const cumFinal = getCumulativeUsage(taskId)
        emitProgress(projectId, 'task_validated', {
          taskId, commitHash: resumeValidation.commitResult?.hash, attempt: attempt + 1,
          totalCost: cumFinal.total_cost, engine,
        })
        emitProgress(projectId, 'task_complete', {
          taskId, tokensInput: cumFinal.total_input, tokensOutput: cumFinal.total_output,
          costUsd: cumFinal.total_cost, attempts: attempt + 1, engine,
        })
        return
      }

      // Resume fix also failed validation — revert everything and block
      await discardChanges(projectPath, baselineHash)
      const cumFinal = getCumulativeUsage(taskId)
      const finalReason = `Validation failed after resume fix: ${typeof resumeValidation.feedback === 'string' ? resumeValidation.feedback.slice(0, 300) : 'see validation report'}`
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, finalReason)
      try {
        dbInner.prepare("UPDATE task_deliverables SET validation_json = ?, status = 'rejected' WHERE task_id = ? AND archived_at IS NULL")
          .run(JSON.stringify(resumeValidation.validationResult), taskId)
      } catch { /* deliverable may not exist */ }
      emitProgress(projectId, 'task_blocked', {
        taskId, reason: finalReason, attempt: attempt + 1, totalCost: cumFinal.total_cost, engine,
      })
      return
    }

    // Non-Claude-Code engine or no session ID — fall back to discard + retry
    dbInner.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').run(taskId)
    dbInner.prepare("UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(taskId)
  }
}

/**
 * CLI Generic Task — runs non-engineering tasks (spec, design, QA, ops) via CLI engine.
 * Simpler than runCliEngineeringTask: no git validation loop, no resume.
 * Validation: checks for expected output files on disk per stage.
 */
async function runCliGenericTask(engine, taskId, projectId, abortController) {
  const db = getDb()

  console.log(`[CliGenericTask] Starting ${engine} generic task ${taskId} for project ${projectId}`)

  // Pre-flight checks
  const availability = await checkEngineAvailability(engine)
  if (!availability.available) {
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, availability.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: availability.reason })
    return
  }

  const auth = await checkEngineAuth(engine)
  if (!auth.authenticated) {
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, auth.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: auth.reason })
    return
  }

  // Build prompt (handles all departments now)
  const promptData = buildCliTaskPrompt(taskId)
  const { prompt, projectPath } = promptData

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const task = getTask(taskId)
  const stageModel = resolveStageModel(projectId, task.stage, task.model_override)
  const model = getEffectiveModel(engine, task, stageModel)

  const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
  const modelLabel = model || 'default'

  console.log(`[CliGenericTask] Engine: ${engineLabel}, Model: ${modelLabel}, Dept: ${task.department_id}, Stage: ${task.stage}`)

  // Ensure Cursor gitignore
  if (engine === 'cursor' && projectPath) {
    ensureCursorGitignore(projectPath)
  }

  const timeout = 600_000  // 10 min default for non-engineering

  // Write system prompt / rules
  let systemPromptFile = null
  if (engine === 'claude-code') {
    systemPromptFile = writeCliSystemPrompt(taskId, prompt)
  } else if (engine === 'cursor' && projectPath) {
    writeCursorTaskRules(projectPath, prompt)
  }

  const cliPrompt = engine === 'cursor'
    ? 'Execute the task as described in .cursor/rules/task.mdc. Read the rules file first, then complete all work.'
    : 'Execute the task described in the system prompt. Complete all work and write deliverables to disk.'

  const attemptId = recordAttemptStart(taskId, 1, `cli:${engine}:${taskId}:1`, model || engineLabel)

  emitProgress(projectId, 'task_progress', {
    taskId,
    message: `Running via ${engineLabel}${model ? ` [${modelLabel}]` : ''}...`,
  })

  // Spawn CLI engine
  const result = await spawnCliEngine(engine, {
    projectPath,
    prompt: cliPrompt,
    systemPromptFile,
    model,
    timeout,
    abortController,
    taskId,
    attempt: 1,
    onProgress: (type, message) => {
      if (abortController._resetTimeout) abortController._resetTimeout()
      emitProgress(projectId, 'task_progress', { taskId, message })
    },
    onEvent: (event) => {
      if (abortController._resetTimeout) abortController._resetTimeout()
      if (event.type === 'assistant' && event.message?.content) {
        for (const block of event.message.content) {
          if (block.type === 'tool_use') {
            const toolName = block.name || 'tool'
            const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
            emitProgress(projectId, 'task_progress', { taskId, message: `🔧 ${toolName}: ${String(input).slice(0, 80)}` })
          }
        }
      }
    },
  })

  console.log(`[CliGenericTask] CLI result — error: ${result.error || 'none'}, cost: ${result.cost}`)

  // Clean up temp files
  if (projectPath) cleanupCliFiles(engine, taskId, projectPath)

  // Record usage
  const usage = {
    prompt_tokens: result.usage?.tokens_input || 0,
    completion_tokens: result.usage?.tokens_output || 0,
  }
  const cost = result.cost ?? calculateCost(model, usage.prompt_tokens, usage.completion_tokens)

  const dbInner = getDb()
  dbInner.prepare(`
    UPDATE task_run_attempts
    SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, result_text = ?, completed_at = datetime('now')
    WHERE id = ?
  `).run(usage.prompt_tokens, usage.completion_tokens, cost, result.error ? 'failed' : 'completed', result.result || null, attemptId)

  if (result.transcriptSummary) {
    dbInner.prepare("UPDATE task_run_attempts SET transcript_summary = ? WHERE id = ?")
      .run(result.transcriptSummary, attemptId)
  }

  // Handle errors
  if (result.error === 'Aborted') {
    transitionTask(taskId, 'queued')
    emitProgress(projectId, 'task_cancelled', { taskId })
    return
  }

  if (result.isRateLimit) {
    transitionTask(taskId, 'queued')
    setTaskStatusReason(taskId, `Rate limit reached on ${engineLabel}`)
    emitProgress(projectId, 'task_blocked', { taskId, reason: `Rate limit on ${engineLabel}`, isRateLimit: true })
    return
  }

  if (result.error) {
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, `${engineLabel} failed: ${result.error.slice(0, 200)}`)
    emitProgress(projectId, 'task_blocked', { taskId, reason: `${engineLabel} failed: ${result.error.slice(0, 200)}` })
    return
  }

  // Success — create deliverable from CLI result
  const cumulative = getCumulativeUsage(taskId)
  try {
    createDeliverable({
      task_id: taskId,
      project_id: projectId,
      department_id: task.department_id || undefined,
      content: result.result || `[${engineLabel} task completed]`,
      summary: (result.result || '').slice(0, 200) || `Completed via ${engineLabel}`,
      model_used: model || engineLabel,
      session_key: `cli:${engine}:${taskId}:1`,
      tokens_input: cumulative.total_input,
      tokens_output: cumulative.total_output,
      cost_usd: cumulative.total_cost,
    })

    emitProgress(projectId, 'task_complete', {
      taskId, tokensInput: cumulative.total_input, tokensOutput: cumulative.total_output,
      costUsd: cumulative.total_cost, attempts: 1, engine,
    })
  } catch (err) {
    console.error(`[CliGenericTask] Deliverable creation failed: ${err.message}`)
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, `Deliverable capture failed: ${err.message}`)
    emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
  }
}


async function runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController, onOcActivity = null) {
  let currentPrompt = prompt
  const db = getDb()

  // Get project path and qa_round for file validation
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const task = db.prepare('SELECT qa_round FROM tasks WHERE id = ?').get(taskId)
  const projectPath = project?.path || null
  const qaRound = task?.qa_round || 1

  // ── QA Test Injection ─────────────────────────────────────────────────
  // If the project uses a CLI engine and has a test command, run tests first
  // and inject results into the QA prompt for real pass/fail data.
  const effectiveEngine = project ? getEffectiveEngine(project, { engine_override: null, stage: 'test' }) : 'openclaw'
  if (effectiveEngine !== 'openclaw' && project?.test_command && projectPath) {
    try {
      emitProgress(projectId, 'task_progress', { taskId, message: 'Running project tests for QA context...' })
      const testOutput = await runProjectTests(projectPath, project.test_command)
      const testBlock = `\n\n## Automated Test Results\n\nThe following test results were captured by running \`${project.test_command}\`:\n\n\`\`\`\n${testOutput.slice(0, 5000)}\n\`\`\`\n\n**Use these results in your QA report.** If tests are failing, report those as bugs.\n`
      currentPrompt = testBlock + currentPrompt
    } catch (err) {
      console.warn(`[TaskRunner] QA test injection failed: ${err.message}`)
      // Non-fatal — QA continues without test data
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

    // Ensure TASK_COMPLETE marker present (same as runStandardTask)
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

    // ── QA-specific validation: check report file on disk ─────────────────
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

/**
 * Capture deliverable for non-engineering tasks (standard flow).
 */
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

/**
 * Execute a full pipeline: iterate stages, run tasks sequentially.
 */
export async function runPipeline(projectId, fromStage, options = {}) {
  const db = getDb()

  // Guard: no concurrent pipelines or active tasks
  const existingPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (existingPipeline) throw new Error('A pipeline is already running for this project')

  const activeTask = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get(projectId)
  if (activeTask) throw new Error(`Task "${activeTask.title}" is already in progress`)

  // Validate stage
  const startIdx = STAGE_ORDER.indexOf(fromStage)
  if (startIdx < 0) throw new Error(`Invalid stage: ${fromStage}`)

  // Create pipeline run record
  const pipelineId = randomUUID()
  db.prepare(`
    INSERT INTO pipeline_runs (id, project_id, status, from_stage, current_stage, log_json, started_at, updated_at)
    VALUES (?, ?, 'running', ?, ?, '[]', datetime('now'), datetime('now'))
  `).run(pipelineId, projectId, fromStage, fromStage)

  emitProgress(projectId, 'pipeline_started', { projectId, fromStage })

  const abortController = new AbortController()
  // Store with pipeline ID so cancel can find it
  activeAbortControllers.set(`pipeline:${projectId}`, abortController)

  try {
    await executePipeline(pipelineId, projectId, startIdx, abortController)
  } finally {
    activeAbortControllers.delete(`pipeline:${projectId}`)
  }
}

/**
 * Internal pipeline execution loop.
 */
async function executePipeline(pipelineId, projectId, startIdx, abortController) {
  const db = getDb()
  let tasksCompleted = 0
  let stagesProcessed = 0
  let qaAutoResume = false  // set true when QA triggers auto-resume to skip build gate check

  for (let si = startIdx; si < STAGE_ORDER.length; si++) {
    if (abortController.signal.aborted) break

    const stage = STAGE_ORDER[si]

    // Update current stage
    db.prepare("UPDATE pipeline_runs SET current_stage = ?, updated_at = datetime('now') WHERE id = ?")
      .run(stage, pipelineId)

    // Check auto-approve for stages beyond the starting stage
    // Skip gate check when looping back from QA auto-resume — that decision already had CEO approval via routing setting
    if (si > startIdx && !qaAutoResume) {
      if (!isAutoApproval(projectId, stage)) {
        db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
        emitProgress(projectId, 'pipeline_paused', { stage, reason: 'Manual review required' })
        return
      }
    }
    if (si > startIdx) {
      emitProgress(projectId, 'stage_advanced', { from: STAGE_ORDER[si - 1], to: stage })
    }
    qaAutoResume = false  // reset after passing through the gate

    // Fetch queued tasks for this stage (fresh from DB each time)
    const stageTasks = db.prepare(
      "SELECT id, title, department_id, stage, task_type FROM tasks WHERE project_id = ? AND stage = ? AND status IN ('queued', 'manual_in_progress') ORDER BY sort_order ASC, created_at ASC"
    ).all(projectId, stage)

    if (stageTasks.length === 0) {
      emitProgress(projectId, 'stage_skipped', { stage, reason: 'No queued tasks' })
      continue
    }

    emitProgress(projectId, 'task_progress', {
      message: `${stageTasks.length} task(s) in ${stage} stage`,
    })

    // ── Pre-flight: ingest .ps-manual-work.md before branch creation ──────
    try {
      const ingestion = await ingestManualWorkFile(projectId)
      if (ingestion.ingested) {
        emitProgress(projectId, 'task_progress', {
          message: `Ingested manual work log: ${ingestion.tasks.length} task(s) created`,
        })
        if (ingestion.warnings.length > 0) {
          emitProgress(projectId, 'task_progress', {
            message: `Manual work warnings: ${ingestion.warnings.join('; ')}`,
          })
        }
      }
    } catch (err) {
      console.warn(`[Pipeline] Manual work ingestion failed: ${err.message}`)
    }

    // ── Branch strategy: create stage branch from main ────────────────────
    // Only for new stage runs. If a branch already exists (resumed pipeline), reuse it.
    let stageBranch = await findActiveStageBranch(projectId)
    if (!stageBranch) {
      stageBranch = await createStageBranch(projectId, stage)
      if (stageBranch) {
        emitProgress(projectId, 'task_progress', {
          message: `🌿 Created branch ${stageBranch}`,
        })
      }
    } else {
      emitProgress(projectId, 'task_progress', {
        message: `🌿 Using existing branch ${stageBranch}`,
      })
    }


    for (const task of stageTasks) {
      if (abortController.signal.aborted) break

      // Update pipeline state
      db.prepare("UPDATE pipeline_runs SET current_task_id = ?, updated_at = datetime('now') WHERE id = ?")
        .run(task.id, pipelineId)

      // ── Manual task check — pause pipeline if task is claimed by CEO ─────
      const freshTask = getTask(task.id)
      if (freshTask?.status === 'manual_in_progress') {
        db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
        emitProgress(projectId, 'pipeline_paused', {
          stage, reason: `⏸ Waiting for manual task: ${task.title}`,
        })
        return
      }

      // ── Wireframe mode check ────────────────────────────────────────────
      if (isWireframeTask(task)) {
        const wireMode = getWireframeMode(projectId)
        if (wireMode === 'off') {
          db.prepare("UPDATE tasks SET status = 'done', updated_at = datetime('now') WHERE id = ?").run(task.id)
          emitProgress(projectId, 'task_skipped', { taskId: task.id, title: task.title, reason: 'Wireframe disabled in project settings' })
          tasksCompleted++
          db.prepare("UPDATE pipeline_runs SET tasks_completed = ?, updated_at = datetime('now') WHERE id = ?")
            .run(tasksCompleted, pipelineId)
          continue
        }
      }

      // Transition task to in_progress
      try {
        startTask(task.id)
      } catch (err) {
        console.error(`[Pipeline] Cannot start task ${task.id}: ${err.message}`)
        emitProgress(projectId, 'task_progress', { taskId: task.id, message: `⚠️ Skipped: ${task.title} — ${err.message}` })
        db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(`Cannot start task "${task.title}": ${err.message}`, pipelineId)
        emitProgress(projectId, 'pipeline_error', { error: `Cannot start task "${task.title}": ${err.message}`, taskId: task.id })
        return
      }

      // Clean stale attempts from any previous failed runs
      db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(task.id)

      activeAbortControllers.set(task.id, abortController)

      try {
        await executeTask(task.id, projectId, abortController)
      } catch (err) {
        console.error(`[TaskRunner] Task ${task.id} failed: ${err.message}`)
        activeAbortControllers.delete(task.id)

        // Check if task was blocked or failed
        const updatedTask = getTask(task.id)
        if (updatedTask?.status === 'blocked') {
          db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
            .run(`Task blocked: ${task.title}`, pipelineId)
          emitProgress(projectId, 'pipeline_error', { error: `Task blocked: ${task.title}`, taskId: task.id })
          return
        }

        // Other errors — stop pipeline
        db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(err.message, pipelineId)
        emitProgress(projectId, 'pipeline_error', { error: err.message, taskId: task.id })
        return
      } finally {
        activeAbortControllers.delete(task.id)
      }

      // ── Post-execution status check ──────────────────────────────────────
      // Task should now be in done/review/pending_review/blocked.
      // Any other status means it failed silently and we must not continue.
      const completedTask = getTask(task.id)
      const finalStatus = completedTask?.status

      // Task reverted to queued — gateway error, timeout, or abort inside execution
      if (finalStatus === 'queued') {
        console.error(`[Pipeline] Task ${task.id} reverted to queued after execution — stopping pipeline`)
        db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(`Task failed: ${task.title}`, pipelineId)
        emitProgress(projectId, 'pipeline_error', { error: `Task "${task.title}" failed (reverted to queued)`, taskId: task.id })
        return
      }

      // Still in_progress/validating — something failed silently, mark blocked
      if (finalStatus === 'in_progress' || finalStatus === 'validating') {
        console.error(`[Pipeline] Task ${task.id} still ${finalStatus} after execution — marking blocked`)
        transitionTask(task.id, 'blocked')
      }

      // Blocked (or just marked blocked above) — auto-retry or error pipeline
      if (finalStatus === 'blocked' || finalStatus === 'in_progress' || finalStatus === 'validating') {
        const pipeExecSettings = getExecutionSettings(projectId)
        if (pipeExecSettings.auto_retry_enabled) {
          const attemptCount = db.prepare('SELECT COUNT(*) as c FROM task_run_attempts WHERE task_id = ?').get(task.id)?.c || 0
          const retryCycles = Math.ceil(attemptCount / 3)
          if (retryCycles <= pipeExecSettings.auto_retry_max) {
            console.log(`[Pipeline] Auto-retry: task ${task.id} blocked, retry ${retryCycles}/${pipeExecSettings.auto_retry_max}`)
            emitProgress(projectId, 'task_progress', { taskId: task.id, message: `Auto-retry ${retryCycles}/${pipeExecSettings.auto_retry_max}...` })
            let retrySucceeded = false
            try {
              const { resetTask } = await import('./taskResetService.js')
              await resetTask(task.id)
              startTask(task.id)
              clearTaskStatusReason(task.id)
              activeAbortControllers.set(task.id, abortController)
              await executeTask(task.id, projectId, abortController)
              const retried = getTask(task.id)
              retrySucceeded = retried?.status === 'done' || retried?.status === 'review' || retried?.status === 'pending_review'
            } catch (retryErr) {
              console.error(`[Pipeline] Auto-retry failed: ${retryErr.message}`)
            } finally {
              activeAbortControllers.delete(task.id)
            }
            if (retrySucceeded) {
              // Re-evaluate the retried task through the normal completion path
              const retriedTask = getTask(task.id)
              if (retriedTask?.status === 'review' || retriedTask?.status === 'pending_review') {
                db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
                emitProgress(projectId, 'pipeline_paused', { stage, reason: `Task "${task.title}" needs manual review (after retry)` })
                return
              }
              // status is 'done' — fall through to tasksCompleted++
            } else {
              db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
                .run(`Task blocked after auto-retry: ${task.title}`, pipelineId)
              emitProgress(projectId, 'pipeline_error', { error: `Task blocked after auto-retry: ${task.title}`, taskId: task.id })
              return
            }
          } else {
            db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
              .run(`Task blocked (auto-retry exhausted): ${task.title}`, pipelineId)
            emitProgress(projectId, 'pipeline_error', { error: `Task blocked (auto-retry exhausted): ${task.title}`, taskId: task.id })
            return
          }
        } else {
          db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
            .run(`Task blocked: ${task.title}`, pipelineId)
          emitProgress(projectId, 'pipeline_error', { error: `Task blocked after validation: ${task.title}`, taskId: task.id })
          return
        }
      }

      // Task needs manual review — pause pipeline for CEO approval
      if (finalStatus === 'review' || finalStatus === 'pending_review') {
        db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
        emitProgress(projectId, 'pipeline_paused', {
          stage, reason: `Task "${task.title}" needs manual review`,
        })
        return
      }

      // Only 'done' should reach here — guard against any unexpected status
      if (finalStatus !== 'done') {
        console.error(`[Pipeline] Task ${task.id} in unexpected status '${finalStatus}' after execution — stopping pipeline`)
        db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(`Task "${task.title}" ended in unexpected status: ${finalStatus}`, pipelineId)
        emitProgress(projectId, 'pipeline_error', { error: `Task "${task.title}" ended in unexpected status: ${finalStatus}`, taskId: task.id })
        return
      }

      tasksCompleted++
      db.prepare("UPDATE pipeline_runs SET tasks_completed = ?, updated_at = datetime('now') WHERE id = ?")
        .run(tasksCompleted, pipelineId)

      // ── QA Bug Routing ────────────────────────────────────────────────────
      // After a test-stage QA task completes, check the recommendation.
      // If Fix Required, create fix tasks + re-test task and route accordingly.
      if (task.stage === 'test' && task.department_id === 'qa' && !abortController.signal.aborted) {
        const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
        const qaResult = await processQaCompletion(projectId, task.id, project?.path || null)

        if (qaResult.action === 'pause') {
          // Store resume hint: CEO should resume from 'build' (fix tasks live there), not current stage
          const resumeFrom = qaResult.fixTaskIds?.length > 0 ? 'build' : stage
          db.prepare("UPDATE pipeline_runs SET status = 'paused', current_stage = ?, updated_at = datetime('now') WHERE id = ?").run(resumeFrom, pipelineId)
          emitProgress(projectId, 'pipeline_paused', { stage: resumeFrom, reason: qaResult.reason })
          emitProgress(projectId, 'qa_bugs_found', {
            recommendation: qaResult.recommendation,
            bugCount: qaResult.bugCount,
            round: qaResult.round,
            fixTaskIds: qaResult.fixTaskIds || [],
            qaTaskId: qaResult.qaTaskId || null,
            resumeFromStage: resumeFrom,
          })
          return
        }

        if (qaResult.action === 'auto_resume') {
          // Tasks created — pipeline will re-enter build stage on next iteration
          emitProgress(projectId, 'qa_bugs_found', {
            recommendation: qaResult.recommendation,
            bugCount: qaResult.bugCount,
            round: qaResult.round,
            fixTaskIds: qaResult.fixTaskIds,
            qaTaskId: qaResult.qaTaskId,
            autoResume: true,
          })
          emitProgress(projectId, 'task_progress', {
            message: `QA found ${qaResult.bugCount} bug(s) — ${qaResult.fixTaskIds.length} fix task(s) queued, re-running build + test (round ${qaResult.round})`,
          })
          // Reset si to build stage index so pipeline loops back
          // We do this by signalling the outer loop to restart from build
          // We break out of the task loop and let the stage loop continue from build
          // by adjusting stageIndex. We return to outer loop with a special signal.
          // Implementation: set si back to build stage before breaking outer loop.
          qaAutoResume = true  // skip the build-stage auto-approve gate on re-entry
          si = STAGE_ORDER.indexOf('build') - 1 // -1 because the for loop will ++ it
          break // break out of task loop back to stage loop
        }

        // action === 'continue' (ship) → advance the gate now (createDeliverable skipped it for QA)
        if (qaResult.recommendation === 'ship') {
          emitProgress(projectId, 'task_progress', { message: 'QA: Ship ✅ — advancing to launch' })
          try {
            await directAdvance(projectId, 'QA passed — auto-advancing stage')
          } catch (e) {
            console.error('[Pipeline] directAdvance after QA ship failed:', e.message)
            // Non-fatal — pipeline continues regardless
          }
        }
      }
      // NOTE: New tasks created by spec plan go to OTHER stages (design, build, etc.)
      // They'll be picked up when the pipeline enters those stages.
      // We don't re-query the current stage's task list mid-loop.

      // Inter-task delay
      if (!abortController.signal.aborted) {
        await new Promise(r => setTimeout(r, INTER_TASK_DELAY_MS))
      }
    }

    stagesProcessed++
    db.prepare("UPDATE pipeline_runs SET stages_completed = ?, updated_at = datetime('now') WHERE id = ?")
      .run(stagesProcessed, pipelineId)

    // After all stage tasks, re-query to check if new tasks appeared (from spec plan)
    // and if gate auto-advanced (handled by createDeliverable side effects)
  }

  if (abortController.signal.aborted) {
    db.prepare("UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?")
      .run(pipelineId)
    emitProgress(projectId, 'pipeline_cancelled', { reason: 'user' })
  } else {
    // Calculate total cost
    const costResult = db.prepare(`
      SELECT COALESCE(SUM(tra.cost_usd), 0) as total_cost
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ?
    `).get(projectId)

    db.prepare("UPDATE pipeline_runs SET status = 'completed', total_cost_usd = ?, updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?")
      .run(costResult?.total_cost || 0, pipelineId)

    const elapsed = Math.round((Date.now() - new Date(db.prepare("SELECT started_at FROM pipeline_runs WHERE id = ?").get(pipelineId)?.started_at).getTime()) / 1000)
    emitProgress(projectId, 'pipeline_complete', { tasksCompleted, totalCost: costResult?.total_cost || 0, elapsed })
  }
}

// ─── Abort / Cancel ─────────────────────────────────────────────────────────

/**
 * Abort a single running task.
 */
export async function abortTask(taskId) {
  const controller = activeAbortControllers.get(taskId)
  if (controller) controller.abort()

  const db = getDb()
  const task = getTask(taskId)
  if (task?.status === 'in_progress' || task?.status === 'validating') {
    // Check if this is a CLI task — need to discard file changes
    const lastAttempt = db.prepare(
      'SELECT session_key FROM task_run_attempts WHERE task_id = ? ORDER BY attempt DESC LIMIT 1'
    ).get(taskId)
    const isCliTask = lastAttempt?.session_key?.startsWith('cli:')

    if (isCliTask) {
      // Discard any file changes the CLI made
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
      // OC task — abort via gateway WS
      try { await abortChat(lastAttempt.session_key, '') } catch (err) {
        console.warn(`[TaskRunner] WS abort failed: ${err.message}`)
      }
    }

    // Clean up and transition back to queued
    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(taskId)
    try { transitionTask(taskId, 'queued') } catch {}
  }

  emitProgress(task?.project_id, 'task_cancelled', { taskId })
}

/**
 * Cancel a running pipeline. Returns { cancelled, actualStatus } so the
 * frontend can sync its state even when the pipeline already finished.
 */
export async function cancelPipeline(projectId) {
  const db = getDb()

  const run = db.prepare("SELECT id, status, current_task_id FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1").get(projectId)

  // No pipeline at all — nothing to cancel
  if (!run) return { cancelled: false, actualStatus: 'none' }

  // Pipeline already in a terminal state — tell the caller so it can sync UI
  if (run.status !== 'running') {
    return { cancelled: false, actualStatus: run.status }
  }

  // Abort the pipeline's controller
  const controller = activeAbortControllers.get(`pipeline:${projectId}`)
  if (controller) controller.abort()

  // Abort current task if one is running
  if (run.current_task_id) {
    try { await abortTask(run.current_task_id) } catch {}
  }

  db.prepare("UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?")
    .run(run.id)

  emitProgress(projectId, 'pipeline_cancelled', { reason: 'user' })
  return { cancelled: true, actualStatus: 'cancelled' }
}

// ─── Pipeline Status ────────────────────────────────────────────────────────

/**
 * Get pipeline status for a project (for frontend hydration on mount).
 */
export function getPipelineStatus(projectId) {
  const db = getDb()

  const run = db.prepare(`
    SELECT * FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1
  `).get(projectId)

  if (!run) return null

  // Build task session keys map from task_run_attempts
  const attempts = db.prepare(`
    SELECT tra.task_id, tra.session_key, tra.attempt
    FROM task_run_attempts tra
    JOIN tasks t ON t.id = tra.task_id
    WHERE t.project_id = ?
    ORDER BY tra.rowid DESC
  `).all(projectId)

  const taskSessionKeys = {}
  for (const a of attempts) {
    if (a.session_key && !taskSessionKeys[a.task_id]) {
      taskSessionKeys[a.task_id] = a.session_key
    }
  }

  return {
    ...run,
    log: JSON.parse(run.log_json || '[]'),
    taskSessionKeys,
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Check gateway chat history for TASK_COMPLETE marker.
 */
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

/**
 * Save raw response to a recovery file when deliverable creation fails.
 */
async function saveRecoveryFile(projectId, taskId, content) {
  try {
    const { writeFile, mkdir } = await import('node:fs/promises')
    const { join } = await import('node:path')
    const { homedir } = await import('node:os')
    const { getDb } = await import('../db/sqlite.js')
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

// ─── Restart Recovery ───────────────────────────────────────────────────────

/**
 * Check for orphaned running pipelines on startup and attempt recovery.
 * Called once when the backend starts.
 */
/**
 * Validate that a single task can be run. Returns { ok: true } or { ok: false, status, error }.
 * @param {string} taskId
 * @returns {{ ok: boolean, status?: number, error?: string, task?: Object }}
 */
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

/**
 * Validate that a pipeline can be started for a project.
 * @param {string} projectId
 * @returns {{ ok: boolean, status?: number, error?: string }}
 */
export function validatePipelineStart(projectId) {
  const db = getDb()
  const existingPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (existingPipeline) return { ok: false, status: 409, error: 'A pipeline is already running for this project' }
  const activeTask = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get(projectId)
  if (activeTask) return { ok: false, status: 409, error: `Task "${activeTask.title}" is already in progress` }
  return { ok: true }
}

/**
 * Get pipeline run history for a project.
 * @param {string} projectId
 * @returns {Array}
 */
export function getPipelineRuns(projectId) {
  const db = getDb()
  const runs = db.prepare(`
    SELECT id, project_id, status, current_stage, from_stage, tasks_completed, stages_completed,
           total_cost_usd, error, log_json, started_at, updated_at, completed_at
    FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC
  `).all(projectId)
  return runs.map(r => ({ ...r, log: JSON.parse(r.log_json || '[]') }))
}

export async function recoverRunningPipelines() {
  const db = getDb()
  const running = db.prepare("SELECT * FROM pipeline_runs WHERE status = 'running'").all()

  if (running.length === 0) return

  console.log(`[TaskRunner] Found ${running.length} orphaned pipeline run(s) — attempting recovery`)

  for (const run of running) {
    if (!run.current_task_id) {
      // No current task — mark as error
      db.prepare("UPDATE pipeline_runs SET status = 'error', error = 'Backend restarted with no active task', updated_at = datetime('now') WHERE id = ?")
        .run(run.id)
      continue
    }

    // Check if the current task completed while we were down
    const lastAttempt = db.prepare(
      'SELECT session_key FROM task_run_attempts WHERE task_id = ? ORDER BY attempt DESC LIMIT 1'
    ).get(run.current_task_id)

    if (lastAttempt?.session_key) {
      try {
        const completedText = await checkHistoryForCompletion(lastAttempt.session_key)
        if (completedText) {
          console.log(`[TaskRunner] Task ${run.current_task_id} completed during restart — capturing deliverable`)
          const task = getTask(run.current_task_id)
          if (task) {
            await captureDeliverable(run.current_task_id, run.project_id, completedText, lastAttempt.session_key, null)
          }
          // Mark pipeline as paused — user should re-trigger to continue
          db.prepare("UPDATE pipeline_runs SET status = 'paused', error = 'Backend restarted — task captured, pipeline paused', updated_at = datetime('now') WHERE id = ?")
            .run(run.id)
          continue
        }
      } catch (err) {
        console.warn(`[TaskRunner] Recovery history check failed: ${err.message}`)
      }
    }

    // Task didn't complete — mark pipeline as error, task as queued
    db.prepare("UPDATE pipeline_runs SET status = 'error', error = 'Backend restarted during task execution', updated_at = datetime('now') WHERE id = ?")
      .run(run.id)
    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(run.current_task_id)
    try { transitionTask(run.current_task_id, 'queued') } catch {}
    console.log(`[TaskRunner] Pipeline ${run.id} marked as error — task ${run.current_task_id} returned to queued`)
  }
}
