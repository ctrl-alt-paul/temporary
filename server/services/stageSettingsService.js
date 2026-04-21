/**
 * Stage Settings — per-project + per-stage decisions: approval, QA routing,
 * wireframe, engine, model, retry, autonomy.
 *
 * This file is a barrel re-exporter only. Actual implementation lives in:
 *
 *   stageSettings/constants.js          — enum values + AUTHORITY_ACTIONS
 *   stageSettings/defaults.js           — defaultStageSetting shape
 *   stageSettings/read.js               — getStageSetting(s)
 *   stageSettings/update.js             — updateStageSettings (upsert)
 *   stageSettings/approval.js           — resolveApproval (authority-first, force_manual strict)
 *   stageSettings/qaRouting.js          — resolveQaRouting (authority-first)
 *   stageSettings/engine.js             — resolveEngine
 *   stageSettings/model.js              — resolveModel
 *   stageSettings/wireframe.js          — resolveWireframeMode + isWireframeTask
 *   stageSettings/retry.js              — resolveRetryPolicy
 *   stageSettings/autonomy.js           — resolveAutonomyMode
 *   stageSettings/executionContext.js   — resolveExecutionContext (composes the others)
 *
 * Known issues affecting this domain are tracked in docs/audit/open-issues.md.
 *
 * @module server/services/stageSettingsService
 */

export { AUTHORITY_ACTIONS } from './stageSettings/constants.js'
export { getStageSetting, getStageSettings } from './stageSettings/read.js'
export { updateStageSettings } from './stageSettings/update.js'
export { resolveApproval } from './stageSettings/approval.js'
export { resolveQaRouting } from './stageSettings/qaRouting.js'
export { resolveEngine } from './stageSettings/engine.js'
export { resolveModel } from './stageSettings/model.js'
export { resolveWireframeMode, isWireframeTask } from './stageSettings/wireframe.js'
export { resolveRetryPolicy } from './stageSettings/retry.js'
export { resolveAutonomyMode } from './stageSettings/autonomy.js'
export { resolveExecutionContext } from './stageSettings/executionContext.js'

// Re-exported from projectService for backward-compat of execution-settings API.
// These aren't stage settings per se but routes still import them from this module.
export {
  getBuildEngine,
  setBuildEngine,
  getExecutionSettings,
  updateExecutionSettings,
} from './projectService.js'
