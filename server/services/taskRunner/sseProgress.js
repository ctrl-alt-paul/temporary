/**
 * SSE progress events + client management for the task runner.
 *
 * One shared SSE manager services every task/pipeline progress broadcast.
 * Events are also persisted into the active pipeline_runs.log_json when
 * one is running, so reconnecting clients can replay history.
 *
 * Extracted from taskRunnerService.js as part of M1 refactor (2026-04-20).
 * @module server/services/taskRunner/sseProgress
 */
import * as pipelineRepo from '../../repos/pipelineRepo.js'
import { createSseClientManager } from '../../utils/sse.js'

// SSE client manager for pipeline progress events
const sseManager = createSseClientManager()

/**
 * Emit a progress event to connected SSE clients and persist to pipeline log.
 */
export function emitProgress(projectId, event, data) {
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
