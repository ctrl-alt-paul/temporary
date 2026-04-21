// Model resolution. Priority:
//   task.model_override
//   → stage.model_engine_override (paired with stage.engine_override)
//   → stage.model_override
//   → project.default_model
//   → null (caller supplies a fallback or fails loudly)

import * as projectRepo from '../../repos/projectRepo.js'
import { getStageSetting } from './read.js'

/**
 * @param {Object} args
 * @param {string} args.projectId
 * @param {string} args.stage
 * @param {string|null} [args.taskOverride]
 * @returns {string|null}
 */
export function resolveModel({ projectId, stage, taskOverride = null }) {
  if (taskOverride) return taskOverride

  const setting = getStageSetting(projectId, stage)
  // If the stage has its own engine override, prefer the engine-paired model.
  if (setting.engine_override && setting.model_engine_override) {
    return setting.model_engine_override
  }
  if (setting.model_override) return setting.model_override

  return projectRepo.findDefaultModel(projectId) || null
}
