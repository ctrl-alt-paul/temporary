// The unified resolver. Every execution path (pipeline, scheduler, heartbeat,
// manual) calls this ONCE at dispatch / decision time and reads the returned
// object. Guarantees identical decisions across paths for identical inputs.
//
// Closes #014 (execution-path drift) by making one resolver the single
// source of decision logic.

import * as projectRepo from '../../repos/projectRepo.js'
import * as taskRepo from '../../repos/taskRepo.js'
import { getStageSetting } from './read.js'
import { resolveApproval } from './approval.js'
import { resolveQaRouting } from './qaRouting.js'
import { resolveEngine } from './engine.js'
import { resolveModel } from './model.js'
import { resolveWireframeMode } from './wireframe.js'
import { resolveRetryPolicy } from './retry.js'
import { resolveAutonomyMode } from './autonomy.js'

/**
 * @typedef {Object} ExecutionContext
 * @property {string} projectId
 * @property {string|null} taskId
 * @property {string} stage
 * @property {{decision: 'auto'|'manual', reason: string}} approval
 * @property {{decision: 'auto'|'pause', reason: string}} qaBugRouting
 * @property {'off'|'manual'|'auto'} wireframeMode
 * @property {string} engine                    concrete engine (never 'auto')
 * @property {string|null} model
 * @property {{auto_retry_enabled: boolean, auto_retry_max: number, timeout_enabled: boolean, timeout_minutes: number}} retryPolicy
 * @property {'manual'|'supervised'|'autonomous'|'continuous'} autonomyMode
 * @property {Object} raw                       { project, task, stageSetting }
 */

/**
 * Resolve every per-project / per-stage decision in one read.
 * Safe for unknown projects (returns conservative defaults).
 *
 * @param {string} projectId
 * @param {string|null} [taskId]  null to resolve at plan-proposal time
 * @returns {ExecutionContext}
 */
export function resolveExecutionContext(projectId, taskId = null) {
  const project = projectRepo.findById(projectId) || null
  const task = taskId ? (taskRepo.findById(taskId) || null) : null
  const stage = task?.stage || project?.stage || 'spec'
  const stageSetting = getStageSetting(projectId, stage)

  return {
    projectId,
    taskId: task?.id || null,
    stage,
    approval: resolveApproval({ projectId, stage }),
    qaBugRouting: resolveQaRouting({ projectId, stage }),
    wireframeMode: resolveWireframeMode({ projectId }),
    engine: resolveEngine({ projectId, stage, taskOverride: task?.engine_override || null }),
    model: resolveModel({ projectId, stage, taskOverride: task?.model_override || null }),
    retryPolicy: resolveRetryPolicy({ projectId }),
    autonomyMode: resolveAutonomyMode({ projectId }),
    raw: { project, task, stageSetting },
  }
}
