/**
 * Stage Settings service — per-project, per-stage overrides for model, approval, and engine.
 * Used by orchestrator to resolve task model/engine and by deliverable review for auto-approval.
 *
 * Priority chain: Task override → Stage override → Project default
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { VALID_ENGINES } from '../constants/engines.js'
import * as stageSettingsRepo from '../repos/stageSettingsRepo.js'
import * as projectRepo from '../repos/projectRepo.js'

// Per spec 08 §6.2, stage `approval_mode` governs deliverable/gate auto-
// approval. Two canonical states — 'auto' (auto-approve when autonomy
// allows) and 'manual' (always queue CEO, regardless of danger-zone
// allowlist). 'force_manual' is kept as a no-code-path alias for 'manual'
// to avoid migrating existing settings, but it's normalised to 'manual'
// by resolveStageApproval.
const VALID_APPROVAL_MODES = ['manual', 'auto', 'force_manual']

// Stages that support settings (post-project creation stages)
const SETTABLE_STAGES = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']

// ─── Default stage settings ─────────────────────────────────────────────

function defaultStageSetting() {
  return {
    model_override: null,
    approval_mode: 'manual',
    qa_bug_routing: 'pause',
    wireframe_mode: 'manual',
    engine_override: null,
    model_engine_override: null,
  }
}

// ─── Read ───────────────────────────────────────────────────────────────

/**
 * Get all stage settings for a project.
 * Returns a map of stage → { model_override, approval_mode, engine_override, model_engine_override, ... }.
 */
export function getStageSettings(projectId) {
  const rows = stageSettingsRepo.findByProjectId(projectId)

  const result = {}
  for (const stage of SETTABLE_STAGES) {
    result[stage] = defaultStageSetting()
  }
  for (const row of rows) {
    if (SETTABLE_STAGES.includes(row.stage)) {
      result[row.stage] = {
        model_override: row.model_override || null,
        approval_mode: VALID_APPROVAL_MODES.includes(row.approval_mode) ? row.approval_mode : 'manual',
        qa_bug_routing: row.qa_bug_routing === 'auto' ? 'auto' : 'pause',
        wireframe_mode: ['off', 'auto', 'manual'].includes(row.wireframe_mode) ? row.wireframe_mode : 'manual',
        engine_override: VALID_ENGINES.includes(row.engine_override) ? row.engine_override : null,
        model_engine_override: row.model_engine_override || null,
      }
    }
  }
  return result
}

/**
 * Get setting for a single stage.
 */
export function getStageSetting(projectId, stage) {
  const row = stageSettingsRepo.findByProjectAndStage(projectId, stage)
  return {
    model_override: row?.model_override || null,
    approval_mode: row?.approval_mode && VALID_APPROVAL_MODES.includes(row.approval_mode) ? row.approval_mode : 'manual',
    qa_bug_routing: row?.qa_bug_routing === 'auto' ? 'auto' : 'pause',
    wireframe_mode: ['off', 'auto', 'manual'].includes(row?.wireframe_mode) ? row.wireframe_mode : 'manual',
    engine_override: VALID_ENGINES.includes(row?.engine_override) ? row.engine_override : null,
    model_engine_override: row?.model_engine_override || null,
  }
}

// ─── Write ──────────────────────────────────────────────────────────────

/**
 * Upsert stage settings for a project.
 * Accepts a map of stage → { model_override?, approval_mode?, engine_override?, model_engine_override?, ... }.
 * Only updates provided fields; omitted fields keep current value.
 */
export function updateStageSettings(projectId, settings) {
  const db = getDb()

  const txn = db.transaction(() => {
    for (const [stage, values] of Object.entries(settings)) {
      if (!SETTABLE_STAGES.includes(stage)) continue
      if (!values || typeof values !== 'object') continue

      // Read current values so partial updates don't clobber unset fields
      const current = stageSettingsRepo.findByProjectAndStage(projectId, stage)

      const modelOverride = values.model_override !== undefined ? (values.model_override || null) : (current?.model_override || null)
      const approvalMode = values.approval_mode !== undefined && VALID_APPROVAL_MODES.includes(values.approval_mode)
        ? values.approval_mode
        : (current?.approval_mode || 'manual')
      const qaBugRouting = values.qa_bug_routing !== undefined && ['pause', 'auto'].includes(values.qa_bug_routing)
        ? values.qa_bug_routing
        : (current?.qa_bug_routing === 'auto' ? 'auto' : 'pause')
      const wireframeMode = values.wireframe_mode !== undefined && ['off', 'auto', 'manual'].includes(values.wireframe_mode)
        ? values.wireframe_mode
        : (current?.wireframe_mode || 'manual')
      const engineOverride = values.engine_override !== undefined
        ? (VALID_ENGINES.includes(values.engine_override) ? values.engine_override : null)
        : (current?.engine_override || null)
      const modelEngineOverride = values.model_engine_override !== undefined
        ? (values.model_engine_override || null)
        : (current?.model_engine_override || null)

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
      })
    }
  })
  txn()

  return getStageSettings(projectId)
}

// ─── Engine Resolution ──────────────────────────────────────────────────

/**
 * Resolve the effective engine for a task.
 * Priority: task.engine_override → stage engine_override → project build_engine
 * Auto resolution: spec/design/QA/ops → openclaw, build → claude-code
 */
export function resolveStageEngine(projectId, stage, taskEngineOverride = null) {
  // Task-level override wins
  if (taskEngineOverride && VALID_ENGINES.includes(taskEngineOverride)) {
    const resolved = resolveAutoEngine(taskEngineOverride, stage)
    return resolved
  }

  // Stage-level override
  const setting = getStageSetting(projectId, stage)
  if (setting.engine_override && VALID_ENGINES.includes(setting.engine_override)) {
    const resolved = resolveAutoEngine(setting.engine_override, stage)
    return resolved
  }

  // Project default
  const projectEngine = projectRepo.findBuildEngine(projectId) || 'openclaw'
  return resolveAutoEngine(projectEngine, stage)
}

/**
 * Resolve 'auto' engine to a concrete engine based on stage.
 * Auto: spec/design/QA/ops → openclaw, build → claude-code
 */
function resolveAutoEngine(engine, stage) {
  if (engine !== 'auto') return engine
  return stage === 'build' ? 'claude-code' : 'openclaw'
}

/**
 * Resolve the effective model for a task.
 * Priority: task.model_override → stage model_engine_override → stage model_override → project default_model → null
 */
export function resolveStageModel(projectId, stage, taskModelOverride = null) {
  if (taskModelOverride) return taskModelOverride

  const setting = getStageSetting(projectId, stage)
  // If stage has an engine override, use its paired model
  if (setting.engine_override && setting.model_engine_override) {
    return setting.model_engine_override
  }
  if (setting.model_override) return setting.model_override

  // Fall back to project-level default model
  return projectRepo.findDefaultModel(projectId) || null
}

// ─── Legacy API (kept for backward compat) ──────────────────────────────

/**
 * Resolve model for a task (legacy).
 * Priority: task.model_override → stage setting → project default_model → department model → null.
 */
export function resolveTaskModel(projectId, stage, departmentModel, taskModelOverride = null) {
  if (taskModelOverride) return taskModelOverride
  const setting = getStageSetting(projectId, stage)
  if (setting.model_override) return setting.model_override

  // Fall back to project-level default model before department default
  return projectRepo.findDefaultModel(projectId) || departmentModel || null
}

/**
 * Check if a stage is set to auto-approve for a project.
 */
export function isAutoApproval(projectId, stage) {
  const setting = getStageSetting(projectId, stage)
  return setting.approval_mode === 'auto'
}

/**
 * Resolve the effective gate-approval decision for a project+stage, per
 * spec 08 §6.2.
 *
 *   - 'auto'                          → auto-approve (in autonomous /
 *                                       continuous; queue in supervised)
 *   - 'manual' (also 'force_manual')  → always queue CEO, regardless of
 *                                       autonomy mode or danger-zone
 *                                       allowlist
 *
 * The danger-zone allowlist does NOT override stage `manual` — the
 * allowlist gates OTHER tools (publish_definition_version etc.). Gate and
 * deliverable approval are governed by stage settings only.
 * Previous behaviour (Slice 3 allowlist-overrides-manual) was a spec drift
 * and has been reverted. 'force_manual' is kept as an alias for 'manual'
 * so pre-existing DB rows still work.
 *
 * @param {Object} input
 * @param {string} input.projectId
 * @param {string} input.stage
 * @returns {{ decision: 'auto'|'manual', reason: string }}
 */
export function resolveStageApproval({ projectId, stage }) {
  const setting = getStageSetting(projectId, stage)
  const approvalMode = setting.approval_mode
  if (approvalMode === 'auto') return { decision: 'auto', reason: 'stage_auto' }
  // 'manual' and 'force_manual' both queue CEO. Spec does not distinguish.
  return { decision: 'manual', reason: 'stage_manual' }
}

// ─── Build Engine & Execution Settings (moved to projectService) ────────
// Re-exported for backward compatibility.
export { getBuildEngine, setBuildEngine, getExecutionSettings, updateExecutionSettings } from './projectService.js'

// ─── Wireframe / QA Helpers ─────────────────────────────────────────────

/**
 * Get wireframe mode for a project: 'off' | 'manual' | 'auto'. Defaults to 'manual'.
 */
export function getWireframeMode(projectId) {
  const setting = getStageSetting(projectId, 'design')
  return setting.wireframe_mode || 'manual'
}

/**
 * Check if a task is a wireframe task — by type or title fallback.
 */
export function isWireframeTask(task) {
  if (task.task_type === 'wireframe') return true
  if (task.stage === 'design' && task.title && task.title.toLowerCase().includes('wireframe')) return true
  return false
}
