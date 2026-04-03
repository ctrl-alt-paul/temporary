/**
 * Pipeline Executor — orchestrates multi-stage pipeline execution.
 * Contains `executePipeline`, `cancelPipeline`, `getPipelineStatus`,
 * `recoverRunningPipelines`, and pipeline run history queries.
 *
 * Separated from taskRunnerService to isolate pipeline orchestration
 * from individual task execution logic.
 * @module server/services/pipelineExecutor
 */

import { getDb } from '../db/sqlite.js'
import { getTask, startTask, transitionTask } from './taskService.js'
import { isAutoApproval, getWireframeMode, isWireframeTask, getExecutionSettings } from './stageSettingsService.js'
import { processQaCompletion } from './qaBugRoutingService.js'
import { directAdvance } from './gateService.js'
import { createStageBranch, findActiveStageBranch } from './githubService.js'
import { ingestManualWorkFile } from './manualWorkService.js'
import { getEffectiveEngine } from './cliEngineService.js'
import { getChatHistory } from './gatewayWsUtil.js'

// ─── Constants ─────────────────────────────────────────────────────────────

const TASK_COMPLETE_MARKER = '<!--TASK_COMPLETE-->'
const INTER_TASK_DELAY_MS = 1000
const STAGE_ORDER = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']

// ─── External Dependencies (injected) ──────────────────────────────────────

/**
 * These functions are set by taskRunnerService on startup to avoid circular imports.
 * pipelineExecutor needs executeTask (from taskRunnerService) to run individual tasks,
 * and taskRunnerService needs pipelineExecutor for pipeline orchestration.
 */
let _executeTask = null
let _activeAbortControllers = null
let _emitProgress = null
let _captureDeliverable = null

/** Called by taskRunnerService to inject dependencies. */
export function initPipelineExecutor({ executeTask, activeAbortControllers, emitProgress, captureDeliverable }) {
  _executeTask = executeTask
  _activeAbortControllers = activeAbortControllers
  _emitProgress = emitProgress
  _captureDeliverable = captureDeliverable
}

// ─── Pipeline Execution ────────────────────────────────────────────────────

/**
 * Internal pipeline execution loop.
 * Iterates stages from startIdx, runs tasks sequentially, handles QA routing.
 */
export async function executePipeline(pipelineId, projectId, startIdx, abortController) {
  const emitProgress = _emitProgress
  const db = getDb()
  let tasksCompleted = 0
  let stagesProcessed = 0
  let qaAutoResume = false

  for (let si = startIdx; si < STAGE_ORDER.length; si++) {
    if (abortController.signal.aborted) break

    const stage = STAGE_ORDER[si]

    db.prepare("UPDATE pipeline_runs SET current_stage = ?, updated_at = datetime('now') WHERE id = ?")
      .run(stage, pipelineId)

    // Check auto-approve for stages beyond the starting stage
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
    qaAutoResume = false

    // Fetch queued tasks for this stage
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

    // Pre-flight: ingest .ps-manual-work.md before branch creation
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

    // Branch strategy: create stage branch from main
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

      db.prepare("UPDATE pipeline_runs SET current_task_id = ?, updated_at = datetime('now') WHERE id = ?")
        .run(task.id, pipelineId)

      // Manual task check — pause pipeline if task is claimed by CEO
      const freshTask = getTask(task.id)
      if (freshTask?.status === 'manual_in_progress') {
        db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
        emitProgress(projectId, 'pipeline_paused', {
          stage, reason: `⏸ Waiting for manual task: ${task.title}`,
        })
        return
      }

      // Wireframe mode check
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

      _activeAbortControllers.set(task.id, abortController)

      try {
        await _executeTask(task.id, projectId, abortController)
      } catch (err) {
        console.error(`[TaskRunner] Task ${task.id} failed: ${err.message}`)
        _activeAbortControllers.delete(task.id)

        const updatedTask = getTask(task.id)
        if (updatedTask?.status === 'blocked') {
          db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
            .run(`Task blocked: ${task.title}`, pipelineId)
          emitProgress(projectId, 'pipeline_error', { error: `Task blocked: ${task.title}`, taskId: task.id })
          return
        }

        db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(err.message, pipelineId)
        emitProgress(projectId, 'pipeline_error', { error: err.message, taskId: task.id })
        return
      } finally {
        _activeAbortControllers.delete(task.id)
      }

      // Post-execution status check
      const completedTask = getTask(task.id)
      const finalStatus = completedTask?.status

      if (finalStatus === 'queued') {
        console.error(`[Pipeline] Task ${task.id} reverted to queued after execution — stopping pipeline`)
        db.prepare("UPDATE pipeline_runs SET status = 'error', error = ?, updated_at = datetime('now') WHERE id = ?")
          .run(`Task failed: ${task.title}`, pipelineId)
        emitProgress(projectId, 'pipeline_error', { error: `Task "${task.title}" failed (reverted to queued)`, taskId: task.id })
        return
      }

      if (finalStatus === 'in_progress' || finalStatus === 'validating') {
        console.error(`[Pipeline] Task ${task.id} still ${finalStatus} after execution — marking blocked`)
        transitionTask(task.id, 'blocked')
      }

      // Blocked — auto-retry or error pipeline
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
              // Clear status_reason
              db.prepare("UPDATE tasks SET status_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(task.id)
              _activeAbortControllers.set(task.id, abortController)
              await _executeTask(task.id, projectId, abortController)
              const retried = getTask(task.id)
              retrySucceeded = retried?.status === 'done' || retried?.status === 'review' || retried?.status === 'pending_review'
            } catch (retryErr) {
              console.error(`[Pipeline] Auto-retry failed: ${retryErr.message}`)
            } finally {
              _activeAbortControllers.delete(task.id)
            }
            if (retrySucceeded) {
              const retriedTask = getTask(task.id)
              if (retriedTask?.status === 'review' || retriedTask?.status === 'pending_review') {
                db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
                emitProgress(projectId, 'pipeline_paused', { stage, reason: `Task "${task.title}" needs manual review (after retry)` })
                return
              }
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

      // Task needs manual review
      if (finalStatus === 'review' || finalStatus === 'pending_review') {
        db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run(pipelineId)
        emitProgress(projectId, 'pipeline_paused', {
          stage, reason: `Task "${task.title}" needs manual review`,
        })
        return
      }

      // Only 'done' should reach here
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

      // QA Bug Routing
      if (task.stage === 'test' && task.department_id === 'qa' && !abortController.signal.aborted) {
        const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
        const qaResult = await processQaCompletion(projectId, task.id, project?.path || null)

        if (qaResult.action === 'pause') {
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
          qaAutoResume = true
          si = STAGE_ORDER.indexOf('build') - 1
          break
        }

        if (qaResult.recommendation === 'ship') {
          emitProgress(projectId, 'task_progress', { message: 'QA: Ship ✅ — advancing to launch' })
          try {
            await directAdvance(projectId, 'QA passed — auto-advancing stage')
          } catch (e) {
            console.error('[Pipeline] directAdvance after QA ship failed:', e.message)
          }
        }
      }

      // Inter-task delay
      if (!abortController.signal.aborted) {
        await new Promise(r => setTimeout(r, INTER_TASK_DELAY_MS))
      }
    }

    stagesProcessed++
    db.prepare("UPDATE pipeline_runs SET stages_completed = ?, updated_at = datetime('now') WHERE id = ?")
      .run(stagesProcessed, pipelineId)
  }

  if (abortController.signal.aborted) {
    db.prepare("UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?")
      .run(pipelineId)
    _emitProgress(projectId, 'pipeline_cancelled', { reason: 'user' })
  } else {
    const costResult = db.prepare(`
      SELECT COALESCE(SUM(tra.cost_usd), 0) as total_cost
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ?
    `).get(projectId)

    db.prepare("UPDATE pipeline_runs SET status = 'completed', total_cost_usd = ?, updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?")
      .run(costResult?.total_cost || 0, pipelineId)

    const elapsed = Math.round((Date.now() - new Date(db.prepare("SELECT started_at FROM pipeline_runs WHERE id = ?").get(pipelineId)?.started_at).getTime()) / 1000)
    _emitProgress(projectId, 'pipeline_complete', { tasksCompleted, totalCost: costResult?.total_cost || 0, elapsed })
  }
}

// ─── Cancel Pipeline ───────────────────────────────────────────────────────

/**
 * Cancel a running pipeline. Returns { cancelled, actualStatus } so the
 * frontend can sync its state even when the pipeline already finished.
 */
export async function cancelPipeline(projectId, abortTaskFn) {
  const db = getDb()

  const run = db.prepare("SELECT id, status, current_task_id FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1").get(projectId)

  if (!run) return { cancelled: false, actualStatus: 'none' }

  if (run.status !== 'running') {
    return { cancelled: false, actualStatus: run.status }
  }

  const controller = _activeAbortControllers.get(`pipeline:${projectId}`)
  if (controller) controller.abort()

  if (run.current_task_id) {
    try { await abortTaskFn(run.current_task_id) } catch {}
  }

  db.prepare("UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE id = ?")
    .run(run.id)

  _emitProgress(projectId, 'pipeline_cancelled', { reason: 'user' })
  return { cancelled: true, actualStatus: 'cancelled' }
}

// ─── Pipeline Status ───────────────────────────────────────────────────────

/**
 * Get pipeline status for a project (for frontend hydration on mount).
 */
export function getPipelineStatus(projectId) {
  const db = getDb()

  const run = db.prepare(`
    SELECT * FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1
  `).get(projectId)

  if (!run) return null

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

// ─── Pipeline Run History ──────────────────────────────────────────────────

/**
 * Get pipeline run history for a project.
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

// ─── Restart Recovery ──────────────────────────────────────────────────────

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
 * Check for orphaned running pipelines on startup and attempt recovery.
 */
export async function recoverRunningPipelines() {
  const db = getDb()
  const running = db.prepare("SELECT * FROM pipeline_runs WHERE status = 'running'").all()

  if (running.length === 0) return

  console.log(`[TaskRunner] Found ${running.length} orphaned pipeline run(s) — attempting recovery`)

  for (const run of running) {
    if (!run.current_task_id) {
      db.prepare("UPDATE pipeline_runs SET status = 'error', error = 'Backend restarted with no active task', updated_at = datetime('now') WHERE id = ?")
        .run(run.id)
      continue
    }

    const lastAttempt = db.prepare(
      'SELECT session_key FROM task_run_attempts WHERE task_id = ? ORDER BY attempt DESC LIMIT 1'
    ).get(run.current_task_id)

    if (lastAttempt?.session_key) {
      try {
        const completedText = await checkHistoryForCompletion(lastAttempt.session_key)
        if (completedText) {
          console.log(`[TaskRunner] Task ${run.current_task_id} completed during restart — capturing deliverable`)
          const task = getTask(run.current_task_id)
          if (task && _captureDeliverable) {
            await _captureDeliverable(run.current_task_id, run.project_id, completedText, lastAttempt.session_key, null)
          }
          db.prepare("UPDATE pipeline_runs SET status = 'paused', error = 'Backend restarted — task captured, pipeline paused', updated_at = datetime('now') WHERE id = ?")
            .run(run.id)
          continue
        }
      } catch (err) {
        console.warn(`[TaskRunner] Recovery history check failed: ${err.message}`)
      }
    }

    db.prepare("UPDATE pipeline_runs SET status = 'error', error = 'Backend restarted during task execution', updated_at = datetime('now') WHERE id = ?")
      .run(run.id)
    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(run.current_task_id)
    try { transitionTask(run.current_task_id, 'queued') } catch {}
    console.log(`[TaskRunner] Pipeline ${run.id} marked as error — task ${run.current_task_id} returned to queued`)
  }
}

export { STAGE_ORDER }
