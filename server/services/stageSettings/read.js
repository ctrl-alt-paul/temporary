// Read helpers for project_stage_settings. Returns normalised values that
// callers can trust — unknown enum values fall back to defaults.

import { VALID_ENGINES } from '../../constants/engines.js'
import * as stageSettingsRepo from '../../repos/stageSettingsRepo.js'
import {
  VALID_APPROVAL_MODES,
  SETTABLE_STAGES,
  VALID_QA_BUG_ROUTING,
  VALID_WIREFRAME_MODES,
} from './constants.js'
import { defaultStageSetting } from './defaults.js'

function normalise(row) {
  return {
    model_override: row?.model_override || null,
    approval_mode: VALID_APPROVAL_MODES.includes(row?.approval_mode) ? row.approval_mode : 'manual',
    qa_bug_routing: VALID_QA_BUG_ROUTING.includes(row?.qa_bug_routing) ? row.qa_bug_routing : 'pause',
    wireframe_mode: VALID_WIREFRAME_MODES.includes(row?.wireframe_mode) ? row.wireframe_mode : 'manual',
    engine_override: VALID_ENGINES.includes(row?.engine_override) ? row.engine_override : null,
    model_engine_override: row?.model_engine_override || null,
    min_tier_override: Number.isInteger(row?.min_tier_override) ? row.min_tier_override : null,
  }
}

/**
 * Read every stage's setting for a project, filling defaults for any unset stage.
 * @param {string} projectId
 * @returns {Record<string, StageSetting>}  keyed by stage name
 */
export function getStageSettings(projectId) {
  const rows = stageSettingsRepo.findByProjectId(projectId)
  const result = {}
  for (const stage of SETTABLE_STAGES) {
    result[stage] = defaultStageSetting()
  }
  for (const row of rows) {
    if (SETTABLE_STAGES.includes(row.stage)) {
      result[row.stage] = normalise(row)
    }
  }
  return result
}

/**
 * Read a single (project, stage) setting. Returns the default shape if no row exists.
 * @param {string} projectId
 * @param {string} stage
 * @returns {StageSetting}
 */
export function getStageSetting(projectId, stage) {
  const row = stageSettingsRepo.findByProjectAndStage(projectId, stage)
  return normalise(row)
}
