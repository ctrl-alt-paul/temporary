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
import { randomUUID } from 'crypto'
import { sendAndStream, getGatewayConfig } from './gatewayHttpClient.js'
import { setSessionLabel, getChatHistory, abortChat } from './gatewayWsUtil.js'
import { buildTaskPrompt, buildCliTaskPrompt, createDeliverable, calculateCost, processEngineeringCompletion } from './orchestratorService.js'
import { validateDeliverable } from './validationService.js'
import { transitionTask, getTask, startTask } from './taskService.js'
import { isAutoApproval, getWireframeMode, isWireframeTask, getBuildEngine, resolveTaskModel as resolveTaskModelFromSettings } from './stageSettingsService.js'
import { processQaCompletion, validateQaReport } from './qaBugRoutingService.js'
import { directAdvance } from './gateService.js'
import { getEffectiveEngine, getEffectiveModel, spawnCliEngine, writeCliSystemPrompt, writeCursorTaskRules, cleanupCliFiles, ensureCursorGitignore, runProjectTests, discardChanges, getGitDiffSummary, checkEngineAvailability, checkEngineAuth } from './cliEngineService.js'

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

// SSE clients keyed by projectId — Set of response objects
const sseClients = new Map()

// ─── SSE Progress Events ────────────────────────────────────────────────────

/**
 * Emit a progress event to connected SSE clients and persist to pipeline log.
 */
function emitProgress(projectId, event, data) {
  const entry = { time: new Date().toISOString(), event, ...data }

  // Send to connected SSE clients
  const clients = sseClients.get(projectId)
  if (clients) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of clients) {
      try { res.write(payload) } catch { /* client disconnected */ }
    }
  }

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
  if (!sseClients.has(projectId)) sseClients.set(projectId, new Set())
  sseClients.get(projectId).add(res)
  res.on('close', () => {
    const clients = sseClients.get(projectId)
    if (clients) {
      clients.delete(res)
      if (clients.size === 0) sseClients.delete(projectId)
    }
  })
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
async function sendWithStallDetection(sessionKey, prompt, model, abortController) {
  let totalUsage = { prompt_tokens: 0, completion_tokens: 0 }
  let nudgeCount = 0

  // Hard timeout for the entire send+nudge sequence
  const timeoutHandle = setTimeout(() => {
    if (!abortController.signal.aborted) {
      console.log(`[TaskRunner] Task timed out after ${TASK_TIMEOUT_MS / 60000} minutes`)
      abortController.abort()
    }
  }, TASK_TIMEOUT_MS)

  try {
    // Initial send
    const result = await sendAndStream(sessionKey, prompt, {
      model,
      signal: abortController.signal,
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

  const abortController = new AbortController()
  activeAbortControllers.set(taskId, abortController)

  try {
    await executeTask(taskId, projectId, abortController)
  } finally {
    activeAbortControllers.delete(taskId)
  }
}

/**
 * Internal task execution — separated from runTask so pipeline can also call it.
 * Assumes task is already in_progress.
 */
async function executeTask(taskId, projectId, abortController) {
  const db = getDb()
  const task = getTask(taskId)

  // ── CLI Engine Routing ────────────────────────────────────────────────
  // For engineering build tasks, check if a CLI engine should be used
  const isEngineeringBuild = task.department_id === 'engineering' && task.stage === 'build'
  const isQaTask = task.department_id === 'qa'

  if (isEngineeringBuild) {
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
    const engine = getEffectiveEngine(project, task)

    if (engine !== 'openclaw') {
      // CLI Engine path — uses child_process.spawn, not OC gateway
      const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
      emitProgress(projectId, 'task_started', {
        taskId, title: task.title, stage: task.stage, engine,
        message: `Running via ${engineLabel}`,
      })
      await runCliEngineeringTask(engine, taskId, projectId, abortController)
      return
    }
  }

  // ── Standard OC Gateway Path ──────────────────────────────────────────
  // Build prompt (also increments validation_attempts for fresh session key)
  const promptData = buildTaskPrompt(taskId)
  const { prompt, sessionKey, model, isEngineering } = promptData

  const emoji = STAGE_EMOJIS[task.stage] || '📋'
  const label = `${emoji} ${task.title}`

  emitProgress(projectId, 'task_started', {
    taskId, title: task.title, stage: task.stage, sessionKey,
  })

  // Set session label (fire and forget — must be after first message creates session)
  const labelPromise = (async () => {
    await new Promise(r => setTimeout(r, 2000))
    try {
      await setSessionLabel(sessionKey, label, model)
    } catch (err) {
      console.warn(`[TaskRunner] Failed to set session label: ${err.message}`)
    }
  })()

  // Determine OC task runner path
  if (isEngineeringBuild) {
    await runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController)
  } else if (isQaTask) {
    await runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController)
  } else {
    await runStandardTask(taskId, projectId, sessionKey, model, prompt, abortController)
  }

  // Wait for label to finish (best effort)
  await labelPromise.catch(() => {})
}

/**
 * Standard (non-engineering) task execution with deliverable validation.
 * Validates output (TASK_PLAN for spec, files on disk for design/QA/ops, URL for launch).
 * Retries up to MAX_VALIDATION_ATTEMPTS if validation fails.
 */
async function runStandardTask(taskId, projectId, sessionKey, model, prompt, abortController) {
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

    const { text, usage, error } = await sendWithStallDetection(sessionKey, currentPrompt, model, abortController)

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
async function runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, initialPrompt, abortController) {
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

    const { text, usage, error } = await sendWithStallDetection(sessionKey, prompt, model, abortController)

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

  // Pre-flight checks
  const availability = await checkEngineAvailability(engine)
  if (!availability.available) {
    transitionTask(taskId, 'blocked')
    emitProgress(projectId, 'task_blocked', { taskId, reason: availability.reason })
    return
  }

  const auth = await checkEngineAuth(engine)
  if (!auth.authenticated) {
    transitionTask(taskId, 'blocked')
    emitProgress(projectId, 'task_blocked', { taskId, reason: auth.reason })
    return
  }

  // Build prompt (no side effects — no validation_attempts increment, no session key)
  const promptData = buildCliTaskPrompt(taskId)
  const { prompt, projectPath, taskType } = promptData

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const stageModel = resolveTaskModelFromSettings(projectId, 'build', null, null)
  const task = getTask(taskId)
  const model = getEffectiveModel(engine, task, stageModel)

  const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
  const modelLabel = model || 'default'

  // Ensure Cursor gitignore for task.mdc
  if (engine === 'cursor') {
    ensureCursorGitignore(projectPath)
  }

  // Get timeout from runtime_config or use default
  let runtimeConfig = {}
  try { runtimeConfig = JSON.parse(project?.runtime_config || '{}') } catch {}
  const timeout = (runtimeConfig.cli_timeout_ms) || 600_000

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
      await discardChanges(projectPath)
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
      onProgress: (type, message) => {
        emitProgress(projectId, 'task_progress', { taskId, message })
      },
    })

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
      SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, completed_at = datetime('now')
      WHERE id = ?
    `).run(usage.prompt_tokens, usage.completion_tokens, cost, result.error ? 'failed' : 'completed', attemptId)

    // Handle abort
    if (result.error === 'Aborted') {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    // Handle rate limit
    if (result.isRateLimit) {
      transitionTask(taskId, 'queued')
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
      emitProgress(projectId, 'task_blocked', { taskId, reason: result.error })
      return
    }

    // Handle timeout with partial work detection
    if (result.timedOut) {
      const diff = await getGitDiffSummary(projectPath)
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
      await discardChanges(projectPath)
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_blocked', { taskId, reason: `${engineLabel} failed: ${result.error.slice(0, 200)}` })
      return
    }

    // Success path — check for file changes via git diff
    const diff = await getGitDiffSummary(projectPath)
    if (!diff && !result.timedOut) {
      // CLI returned success but made no file changes
      if (attempt < MAX_VALIDATION_ATTEMPTS) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `${engineLabel} completed but no file changes detected — retrying...`,
        })
        continue
      }
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_blocked', { taskId, reason: 'CLI engine completed without creating any files' })
      return
    }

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
    emitProgress(projectId, 'task_validating', { taskId, attempt })

    let validationResult
    try {
      validationResult = await processEngineeringCompletion(projectId, taskId)
    } catch (err) {
      console.error(`[TaskRunner] CLI validation error: ${err.message}`)
      emitProgress(projectId, 'task_failed', { taskId, error: `Validation error: ${err.message}` })
      return
    }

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
      // Final failure — clean up broken state
      await discardChanges(projectPath)
      const cumFinal = getCumulativeUsage(taskId)
      emitProgress(projectId, 'task_blocked', {
        taskId, reason: `Validation failed ${attempt} time(s)`, attempt,
        totalCost: cumFinal.total_cost, engine,
      })
      return
    }

    // Validation failed, retries remaining — discard changes for clean retry
    // Delete failed deliverable (createDeliverable has UNIQUE constraint on task_id)
    dbInner.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(taskId)
    dbInner.prepare("UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(taskId)

    emitProgress(projectId, 'task_validation_failed', {
      taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
      feedback: typeof validationResult.feedback === 'string' ? validationResult.feedback.slice(0, 200) : 'Validation failed',
      engine,
    })
  }
}

async function runQaTaskWithValidation(taskId, projectId, sessionKey, model, prompt, abortController) {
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
  const effectiveEngine = project ? getEffectiveEngine(project, { engine_override: null }) : 'openclaw'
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

    const { text, usage, error } = await sendWithStallDetection(sessionKey, currentPrompt, model, abortController)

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
      "SELECT id, title, department_id, stage, task_type FROM tasks WHERE project_id = ? AND stage = ? AND status = 'queued' ORDER BY sort_order ASC, created_at ASC"
    ).all(projectId, stage)

    if (stageTasks.length === 0) {
      emitProgress(projectId, 'stage_skipped', { stage, reason: 'No queued tasks' })
      continue
    }

    emitProgress(projectId, 'task_progress', {
      message: `${stageTasks.length} task(s) in ${stage} stage`,
    })

    for (const task of stageTasks) {
      if (abortController.signal.aborted) break

      // Update pipeline state
      db.prepare("UPDATE pipeline_runs SET current_task_id = ?, updated_at = datetime('now') WHERE id = ?")
        .run(task.id, pipelineId)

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
        console.error(`[TaskRunner] Cannot start task ${task.id}: ${err.message}`)
        // Task may already be done or blocked — skip it
        continue
      }

      // Store abort controller for this task too (for abort endpoint)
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

      // Check result — task should now be in review/pending_review/done/blocked
      const completedTask = getTask(task.id)
      // Abnormal: task still in_progress after executeTask returned — something failed silently
      if (completedTask?.status === 'in_progress' || completedTask?.status === 'validating') {
        console.error(`[Pipeline] Task ${task.id} still ${completedTask.status} after execution — marking blocked`)
        transitionTask(task.id, 'blocked')
      }
      if (completedTask?.status === 'blocked' || completedTask?.status === 'in_progress' || completedTask?.status === 'validating') {
        db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(`Task blocked: ${task.title}`, pipelineId)
        emitProgress(projectId, 'pipeline_error', { error: `Task blocked after validation: ${task.title}`, taskId: task.id })
        return
      }

      // If task needs manual review (not auto-approved), pause the pipeline.
      // The CEO must approve the deliverable before the pipeline can continue.
      if (completedTask?.status === 'review' || completedTask?.status === 'pending_review') {
        db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
        emitProgress(projectId, 'pipeline_paused', {
          stage, reason: `Task "${task.title}" needs manual review`,
        })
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

  // Also abort via gateway WS (belt and suspenders)
  const task = getTask(taskId)
  if (task?.status === 'in_progress' || task?.status === 'validating') {
    // Try to find the session key from the most recent attempt    const db = getDb()
    const lastAttempt = db.prepare(
      'SELECT session_key FROM task_run_attempts WHERE task_id = ? ORDER BY attempt DESC LIMIT 1'
    ).get(taskId)

    if (lastAttempt?.session_key) {
      try { await abortChat(lastAttempt.session_key, '') } catch (err) {
        console.warn(`[TaskRunner] WS abort failed: ${err.message}`)
      }
    }

    // Transition back to queued
    try { transitionTask(taskId, 'queued') } catch {}
  }

  emitProgress(task?.project_id, 'task_cancelled', { taskId })
}

/**
 * Cancel a running pipeline.
 */
export async function cancelPipeline(projectId) {
  const db = getDb()

  const run = db.prepare("SELECT id, current_task_id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (!run) throw new Error('No running pipeline for this project')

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
    try { transitionTask(run.current_task_id, 'queued') } catch {}
    console.log(`[TaskRunner] Pipeline ${run.id} marked as error — task ${run.current_task_id} returned to queued`)
  }
}
