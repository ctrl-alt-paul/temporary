/**
 * Stage Settings service — per-project, per-stage overrides for model and approval mode.
 * Used by orchestrator to resolve task model and by deliverable review for auto-approval.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'

const VALID_APPROVAL_MODES = ['manual', 'auto']
const VALID_ENGINES = ['openclaw', 'claude-code', 'cursor', 'auto']

// Stages that support settings (post-project creation stages)
const SETTABLE_STAGES = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']

/**
 * Get all stage settings for a project.
 * Returns a map of stage → { model_override, approval_mode }.
 * Missing stages default to { model_override: null, approval_mode: 'manual' }.
 */
export function getStageSettings(projectId) {
  const db = getDb()
  const rows = db.prepare(
    'SELECT stage, model_override, approval_mode, qa_bug_routing, wireframe_mode FROM project_stage_settings WHERE project_id = ?'
  ).all(projectId)

  const result = {}
  for (const stage of SETTABLE_STAGES) {
    result[stage] = { model_override: null, approval_mode: 'manual', qa_bug_routing: 'pause', wireframe_mode: 'manual' }
  }
  for (const row of rows) {
    if (SETTABLE_STAGES.includes(row.stage)) {
      result[row.stage] = {
        model_override: row.model_override || null,
        approval_mode: VALID_APPROVAL_MODES.includes(row.approval_mode) ? row.approval_mode : 'manual',
        qa_bug_routing: row.qa_bug_routing === 'auto' ? 'auto' : 'pause',
        wireframe_mode: ['off', 'auto', 'manual'].includes(row.wireframe_mode) ? row.wireframe_mode : 'manual',
      }
    }
  }
  return result
}

/**
 * Get setting for a single stage. Returns { model_override, approval_mode }.
 */
export function getStageSetting(projectId, stage) {
  const db = getDb()
  const row = db.prepare(
    'SELECT model_override, approval_mode, qa_bug_routing, wireframe_mode FROM project_stage_settings WHERE project_id = ? AND stage = ?'
  ).get(projectId, stage)
  return {
    model_override: row?.model_override || null,
    approval_mode: row?.approval_mode && VALID_APPROVAL_MODES.includes(row.approval_mode) ? row.approval_mode : 'manual',
    qa_bug_routing: row?.qa_bug_routing === 'auto' ? 'auto' : 'pause',
    wireframe_mode: ['off', 'auto', 'manual'].includes(row?.wireframe_mode) ? row.wireframe_mode : 'manual',
  }
}

/**
 * Upsert stage settings for a project. Accepts a map of stage → { model_override?, approval_mode? }.
 * Only updates provided fields; omitted fields keep current value.
 */
export function updateStageSettings(projectId, settings) {
  const db = getDb()
  const upsert = db.prepare(`
    INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode, qa_bug_routing, wireframe_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id, stage) DO UPDATE SET
      model_override = excluded.model_override,
      approval_mode = excluded.approval_mode,
      qa_bug_routing = excluded.qa_bug_routing,
      wireframe_mode = excluded.wireframe_mode,
      updated_at = datetime('now')
  `)

  const results = []
  const txn = db.transaction(() => {
    for (const [stage, values] of Object.entries(settings)) {
      if (!SETTABLE_STAGES.includes(stage)) continue
      if (!values || typeof values !== 'object') continue

      // Read current values so partial updates don't clobber unset fields
      const current = db.prepare(
        'SELECT model_override, approval_mode FROM project_stage_settings WHERE project_id = ? AND stage = ?'
      ).get(projectId, stage)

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

      upsert.run(
        randomUUID(),
        projectId,
        stage,
        modelOverride,
        approvalMode,
        qaBugRouting,
        wireframeMode
      )
      results.push({ stage, model_override: modelOverride, approval_mode: approvalMode, qa_bug_routing: qaBugRouting, wireframe_mode: wireframeMode })
    }
  })
  txn()

  return getStageSettings(projectId)
}

/**
 * Resolve model for a task.
 * Priority: task.model_override → stage setting → department model → null.
 */
export function resolveTaskModel(projectId, stage, departmentModel, taskModelOverride = null) {
  if (taskModelOverride) return taskModelOverride
  const setting = getStageSetting(projectId, stage)
  return setting.model_override || departmentModel || null
}

/**
 * Check if a stage is set to auto-approve for a project.
 */
export function isAutoApproval(projectId, stage) {
  const setting = getStageSetting(projectId, stage)
  return setting.approval_mode === 'auto'
}

/**
 * Get the build engine for a project.
 * Returns 'openclaw' | 'claude-code' | 'cursor' | 'auto'
 */
export function getBuildEngine(projectId) {
  const db = getDb()
  const row = db.prepare('SELECT build_engine FROM projects WHERE id = ?').get(projectId)
  const engine = row?.build_engine || 'openclaw'
  return VALID_ENGINES.includes(engine) ? engine : 'openclaw'
}

/**
 * Set the build engine for a project.
 */
export function setBuildEngine(projectId, engine) {
  if (!VALID_ENGINES.includes(engine)) throw new Error(`Invalid engine: ${engine}`)
  const db = getDb()
  db.prepare("UPDATE projects SET build_engine = ?, updated_at = datetime('now') WHERE id = ?").run(engine, projectId)
  return engine
}

/**
 * Get wireframe mode for a project: 'off' | 'manual' | 'auto'. Defaults to 'manual'.
 */
export function getWireframeMode(projectId) {
  const setting = getStageSetting(projectId, 'design')
  return setting.wireframe_mode || 'manual'
}

/**
 * Check if a task is a wireframe task — by type or title fallback.
 * Belt-and-suspenders: catches cases where the product agent forgot to set type='wireframe'.
 */
export function isWireframeTask(task) {
  if (task.task_type === 'wireframe') return true
  if (task.stage === 'design' && task.title && task.title.toLowerCase().includes('wireframe')) return true
  return false
}
