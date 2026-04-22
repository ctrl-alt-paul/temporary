// Upsert partial stage settings. Only provided fields are written; omitted
// fields preserve current DB values. Used by StageSettingsDialog on the
// project detail page and by the Phase-2 ProjectSettingsPanel.

import { randomUUID } from 'node:crypto'
import { VALID_ENGINES } from '../../constants/engines.js'
import { getDb } from '../../db/sqlite.js'
import * as stageSettingsRepo from '../../repos/stageSettingsRepo.js'
import {
  VALID_APPROVAL_MODES,
  SETTABLE_STAGES,
  VALID_QA_BUG_ROUTING,
  VALID_WIREFRAME_MODES,
} from './constants.js'
import { getStageSettings } from './read.js'

/**
 * Upsert stage settings for a project.
 * @param {string} projectId
 * @param {Record<string, Partial<StageSetting>>} settings  stage → partial setting
 * @returns {Record<string, StageSetting>}  fresh read of all stages after upsert
 */
export function updateStageSettings(projectId, settings) {
  const db = getDb()

  const txn = db.transaction(() => {
    for (const [stage, values] of Object.entries(settings)) {
      if (!SETTABLE_STAGES.includes(stage)) continue
      if (!values || typeof values !== 'object') continue

      // Read current values so partial updates don't clobber unset fields
      const current = stageSettingsRepo.findByProjectAndStage(projectId, stage)

      const modelOverride = values.model_override !== undefined
        ? (values.model_override || null)
        : (current?.model_override || null)
      const approvalMode = values.approval_mode !== undefined && VALID_APPROVAL_MODES.includes(values.approval_mode)
        ? values.approval_mode
        : (current?.approval_mode || 'manual')
      const qaBugRouting = values.qa_bug_routing !== undefined && VALID_QA_BUG_ROUTING.includes(values.qa_bug_routing)
        ? values.qa_bug_routing
        : (current?.qa_bug_routing === 'auto' ? 'auto' : 'pause')
      const wireframeMode = values.wireframe_mode !== undefined && VALID_WIREFRAME_MODES.includes(values.wireframe_mode)
        ? values.wireframe_mode
        : (current?.wireframe_mode || 'manual')
      const engineOverride = values.engine_override !== undefined
        ? (VALID_ENGINES.includes(values.engine_override) ? values.engine_override : null)
        : (current?.engine_override || null)
      const modelEngineOverride = values.model_engine_override !== undefined
        ? (values.model_engine_override || null)
        : (current?.model_engine_override || null)
      // Phase 2 P2a — surface the existing per-stage min_tier_override column
      // (added in migration 073; read by tierResolverPhaseE but never writeable
      // from the UI). Accept integers 1-5; anything else → clear to null.
      const minTierOverride = values.min_tier_override !== undefined
        ? (Number.isInteger(values.min_tier_override) && values.min_tier_override >= 1 && values.min_tier_override <= 5
            ? values.min_tier_override
            : null)
        : (Number.isInteger(current?.min_tier_override) ? current.min_tier_override : null)

      stageSettingsRepo.upsert({
        id: randomUUID(),
        project_id: projectId,
        stage,
        model_override: modelOverride,
        approval_mode: approvalMode,
        qa_bug_routing: qaBugRouting,
        wireframe_mode: wireframeMode,
        engine_override: engineOverride,
        model_engine_override: modelEngineOverride,
        min_tier_override: minTierOverride,
      })
    }
  })
  txn()

  return getStageSettings(projectId)
}
