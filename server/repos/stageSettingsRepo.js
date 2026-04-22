/**
 * @module stageSettingsRepo
 * Repository for project_stage_settings table queries.
 * All direct SQL access for stage settings is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

export function findByProjectId(projectId, db = getDb()) {
  return db.prepare(
    `SELECT stage, model_override, approval_mode, qa_bug_routing, wireframe_mode,
            engine_override, model_engine_override, min_tier_override
     FROM project_stage_settings WHERE project_id = ?`
  ).all(projectId)
}

export function findByProjectAndStage(projectId, stage, db = getDb()) {
  return db.prepare(
    `SELECT model_override, approval_mode, qa_bug_routing, wireframe_mode,
            engine_override, model_engine_override, min_tier_override
     FROM project_stage_settings WHERE project_id = ? AND stage = ?`
  ).get(projectId, stage)
}

export function upsert(fields, db = getDb()) {
  const { id, project_id, stage, ...rest } = fields
  const allCols = ['id', 'project_id', 'stage', ...Object.keys(rest)]
  const allVals = [id, project_id, stage, ...Object.values(rest)]
  const updateParts = Object.keys(rest).map(k => `${k} = excluded.${k}`)
  const placeholders = allCols.map(() => '?').join(', ')
  db.prepare(
    `INSERT INTO project_stage_settings (${allCols.join(', ')}) VALUES (${placeholders})
     ON CONFLICT(project_id, stage) DO UPDATE SET ${updateParts.join(', ')}`
  ).run(...allVals)
}

export function deleteByProjectId(projectId, db = getDb()) {
  db.prepare('DELETE FROM project_stage_settings WHERE project_id = ?').run(projectId)
}
