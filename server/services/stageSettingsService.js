/**
 * Stage Settings service — per-project, per-stage overrides for model, approval, and engine.
 * Used by orchestrator to resolve task model/engine and by deliverable review for auto-approval.
 *
 * Priority chain: Task override → Stage override → Project default
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'

const VALID_APPROVAL_MODES = ['manual', 'auto']
const VALID_ENGINES = ['openclaw', 'claude-code', 'cursor', 'auto']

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
  const db = getDb()
  const rows = db.prepare(
    'SELECT stage, model_override, approval_mode, qa_bug_routing, wireframe_mode, engine_override, model_engine_override FROM project_stage_settings WHERE project_id = ?'
  ).all(projectId)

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
  const db = getDb()
  const row = db.prepare(
    'SELECT model_override, approval_mode, qa_bug_routing, wireframe_mode, engine_override, model_engine_override FROM project_stage_settings WHERE project_id = ? AND stage = ?'
  ).get(projectId, stage)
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
  const upsert = db.prepare(`
    INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode, qa_bug_routing, wireframe_mode, engine_override, model_engine_override)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id, stage) DO UPDATE SET
      model_override = excluded.model_override,
      approval_mode = excluded.approval_mode,
      qa_bug_routing = excluded.qa_bug_routing,
      wireframe_mode = excluded.wireframe_mode,
      engine_override = excluded.engine_override,
      model_engine_override = excluded.model_engine_override,
      updated_at = datetime('now')
  `)

  const txn = db.transaction(() => {
    for (const [stage, values] of Object.entries(settings)) {
      if (!SETTABLE_STAGES.includes(stage)) continue
      if (!values || typeof values !== 'object') continue

      // Read current values so partial updates don't clobber unset fields
      const current = db.prepare(
        'SELECT model_override, approval_mode, qa_bug_routing, wireframe_mode, engine_override, model_engine_override FROM project_stage_settings WHERE project_id = ? AND stage = ?'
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
      const engineOverride = values.engine_override !== undefined
        ? (VALID_ENGINES.includes(values.engine_override) ? values.engine_override : null)
        : (current?.engine_override || null)
      const modelEngineOverride = values.model_engine_override !== undefined
        ? (values.model_engine_override || null)
        : (current?.model_engine_override || null)

      upsert.run(
        randomUUID(),
        projectId,
        stage,
        modelOverride,
        approvalMode,
        qaBugRouting,
        wireframeMode,
        engineOverride,
        modelEngineOverride
      )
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
  const db = getDb()
  const row = db.prepare('SELECT build_engine FROM projects WHERE id = ?').get(projectId)
  const projectEngine = row?.build_engine || 'openclaw'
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
  const db = getDb()
  const row = db.prepare('SELECT default_model FROM projects WHERE id = ?').get(projectId)
  return row?.default_model || null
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
  const db = getDb()
  const row = db.prepare('SELECT default_model FROM projects WHERE id = ?').get(projectId)
  return row?.default_model || departmentModel || null
}

/**
 * Check if a stage is set to auto-approve for a project.
 */
export function isAutoApproval(projectId, stage) {
  const setting = getStageSetting(projectId, stage)
  return setting.approval_mode === 'auto'
}

/**
 * Get the build engine and default model for a project.
 * Returns { build_engine, default_model }.
 */
export function getBuildEngine(projectId) {
  const db = getDb()
  const row = db.prepare('SELECT build_engine, default_model FROM projects WHERE id = ?').get(projectId)
  const engine = row?.build_engine || 'openclaw'
  return {
    build_engine: VALID_ENGINES.includes(engine) ? engine : 'openclaw',
    default_model: row?.default_model || null,
  }
}

/**
 * Set the build engine and/or default model for a project.
 * Accepts { engine?, default_model? } — updates only provided fields.
 */
export function setBuildEngine(projectId, { engine, default_model } = {}) {
  const db = getDb()
  const updates = []
  const params = []

  if (engine !== undefined) {
    if (!VALID_ENGINES.includes(engine)) throw new Error(`Invalid engine: ${engine}`)
    updates.push('build_engine = ?')
    params.push(engine)
  }

  if (default_model !== undefined) {
    updates.push('default_model = ?')
    params.push(default_model || null)
  }

  if (updates.length === 0) throw new Error('No fields to update')

  updates.push("updated_at = datetime('now')")
  params.push(projectId)

  db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params)
  return getBuildEngine(projectId)
}

// ─── Execution Settings ─────────────────────────────────────────────────

/**
 * Get execution settings for a project (timeout + auto-retry).
 */
export function getExecutionSettings(projectId) {
  const db = getDb()
  const row = db.prepare(
    'SELECT timeout_enabled, timeout_minutes, auto_retry_enabled, auto_retry_max FROM projects WHERE id = ?'
  ).get(projectId)
  return {
    timeout_enabled: !!row?.timeout_enabled,
    timeout_minutes: row?.timeout_minutes ?? 15,
    auto_retry_enabled: !!row?.auto_retry_enabled,
    auto_retry_max: row?.auto_retry_max ?? 2,
  }
}

/**
 * Update execution settings for a project.
 */
export function updateExecutionSettings(projectId, settings) {
  const db = getDb()
  const current = getExecutionSettings(projectId)

  const timeoutEnabled = settings.timeout_enabled !== undefined ? (settings.timeout_enabled ? 1 : 0) : (current.timeout_enabled ? 1 : 0)
  // Enforce minimum 5 minutes
  let timeoutMinutes = settings.timeout_minutes !== undefined ? settings.timeout_minutes : current.timeout_minutes
  if (timeoutMinutes < 5) timeoutMinutes = 5
  if (timeoutMinutes > 120) timeoutMinutes = 120

  const autoRetryEnabled = settings.auto_retry_enabled !== undefined ? (settings.auto_retry_enabled ? 1 : 0) : (current.auto_retry_enabled ? 1 : 0)
  let autoRetryMax = settings.auto_retry_max !== undefined ? settings.auto_retry_max : current.auto_retry_max
  if (autoRetryMax < 1) autoRetryMax = 1
  if (autoRetryMax > 5) autoRetryMax = 5

  db.prepare(`
    UPDATE projects SET
      timeout_enabled = ?, timeout_minutes = ?,
      auto_retry_enabled = ?, auto_retry_max = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(timeoutEnabled, timeoutMinutes, autoRetryEnabled, autoRetryMax, projectId)

  return getExecutionSettings(projectId)
}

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
