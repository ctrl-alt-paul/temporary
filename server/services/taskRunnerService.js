/**
 * Task Runner Service — server-side task and pipeline execution.
 * Entry point for running single tasks and pipelines.
 *
 * Key responsibilities retained here:
 * - Route tasks to CLI engine or OC gateway
 * - Decision-record stash + quality-floor veto short-circuit
 * - Pipeline entry point (runPipeline) — delegates to pipelineExecutor
 * - Task abort + cancel
 * - Pre-run validation helpers for HTTP routes
 *
 * Extracted modules (M1 refactor — 2026-04-20):
 * - taskRunner/sseProgress.js — SSE client manager + emitProgress
 * - taskRunner/helpers.js — constants, stall detection, file-path
 *   extraction, recovery file, deliverable capture, attempt evidence
 * - taskRunner/standardTask.js — runStandardTask
 * - taskRunner/engineeringTask.js — runEngineeringTaskWithValidation
 * - taskRunner/qaTask.js — runQaTaskWithValidation (see concern #04 TODO)
 *
 * Extracted earlier:
 * - CLI task execution: cliTaskRunner.js
 * - Pipeline orchestration: pipelineExecutor.js
 *
 * @module server/services/taskRunnerService
 */
import { getDb } from '../db/sqlite.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as taskRepo from '../repos/taskRepo.js'
import * as pipelineRepo from '../repos/pipelineRepo.js'
import * as attemptRepo from '../repos/attemptRepo.js'
import { clearPendingDecision } from './attemptLifecycle.js'
import { stashForRun as stashDecisionForRun } from './dex/runDecision.js'
import * as projectRepo from '../repos/projectRepo.js'
import { randomUUID } from 'crypto'
import { setSessionLabel, abortChat } from './gatewayWsUtil.js'
import { buildTaskPrompt } from './orchestratorService.js'
import { transitionTask, getTask, startTask } from './taskService.js'
import { resolveEngine, getExecutionSettings } from './stageSettingsService.js'
import { getEffectiveEngine } from './cliEngineService.js'
import { discardChanges, findBaselineHash } from '../utils/git.js'
import { runCliEngineeringTask, runCliGenericTask } from './cliTaskRunner.js'
import { NotFoundError, ValidationError, PipelineRunningError, ConflictError } from '../utils/errors.js'
import { executePipeline, cancelPipeline as cancelPipelineImpl, getPipelineStatus as getPipelineStatusImpl, recoverRunningPipelines as recoverRunningPipelinesImpl, getPipelineRuns as getPipelineRunsImpl, initPipelineExecutor, STAGE_ORDER } from './pipelineExecutor.js'

// Extracted modules (M1 refactor)
import { emitProgress, addSseClient } from './taskRunner/sseProgress.js'
import { STAGE_EMOJIS, captureDeliverable } from './taskRunner/helpers.js'
import { runStandardTask } from './taskRunner/standardTask.js'
import { runEngineeringTaskWithValidation } from './taskRunner/engineeringTask.js'
import { runQaTaskWithValidation } from './taskRunner/qaTask.js'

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

// ─── SSE re-export ──────────────────────────────────────────────────────────
// Routes import addSseClient from here for backward compatibility.

export { addSseClient }

// ─── Initialize Pipeline Executor ──────────────────────────────────────────

initPipelineExecutor({
  executeTask,
  activeAbortControllers,
  emitProgress,
  captureDeliverable,
})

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
  const stageEngineOverride = resolveEngine({ projectId, stage: task.stage, taskOverride: task.engine_override })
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
  const { prompt, sessionKey, model } = promptData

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
