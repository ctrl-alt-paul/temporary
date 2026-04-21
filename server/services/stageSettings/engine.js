// Engine resolution — picks the concrete engine name a task should run with.
// Priority: task override > stage override > project default > auto→concrete.

import { VALID_ENGINES } from '../../constants/engines.js'
import * as projectRepo from '../../repos/projectRepo.js'
import { getStageSetting } from './read.js'

/**
 * Resolve `'auto'` to a concrete engine based on stage.
 * spec/design/QA/ops → openclaw; build → claude-code.
 */
function resolveAutoEngine(engine, stage) {
  if (engine !== 'auto') return engine
  return stage === 'build' ? 'claude-code' : 'openclaw'
}

/**
 * @param {Object} args
 * @param {string} args.projectId
 * @param {string} args.stage
 * @param {string|null} [args.taskOverride]
 * @returns {string}  a concrete engine name from VALID_ENGINES (never 'auto')
 */
export function resolveEngine({ projectId, stage, taskOverride = null }) {
  // Task-level override wins.
  if (taskOverride && VALID_ENGINES.includes(taskOverride)) {
    return resolveAutoEngine(taskOverride, stage)
  }

  // Stage-level override.
  const setting = getStageSetting(projectId, stage)
  if (setting.engine_override && VALID_ENGINES.includes(setting.engine_override)) {
    return resolveAutoEngine(setting.engine_override, stage)
  }

  // Project default, then fall back to openclaw.
  const projectEngine = projectRepo.findBuildEngine(projectId) || 'openclaw'
  return resolveAutoEngine(projectEngine, stage)
}
