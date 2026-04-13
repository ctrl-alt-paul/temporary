/**
 * @module chatSettingsRepo
 * Repository for chat_surface_settings table queries.
 * Stores per-surface context injection settings for Ideas Lab and Project Chat.
 */
import { getDb } from '../db/sqlite.js'

/** Find settings for a specific surface (idea or project). */
export function findBySurface(surfaceType, surfaceId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM chat_surface_settings WHERE surface_type = ? AND surface_id = ?'
  ).get(surfaceType, surfaceId)
}

/** Upsert settings — insert or update on conflict. */
export function upsert(fields, db = getDb()) {
  const { id, surface_type, surface_id, threshold_hours, turn_refresh_count } = fields
  db.prepare(
    `INSERT INTO chat_surface_settings (id, surface_type, surface_id, threshold_hours, turn_refresh_count)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(surface_type, surface_id) DO UPDATE SET
       threshold_hours = excluded.threshold_hours,
       turn_refresh_count = excluded.turn_refresh_count,
       updated_at = datetime('now')`
  ).run(id, surface_type, surface_id, threshold_hours, turn_refresh_count)
}

/** Delete settings for a surface (e.g. when idea/project is deleted). */
export function deleteBySurface(surfaceType, surfaceId, db = getDb()) {
  db.prepare(
    'DELETE FROM chat_surface_settings WHERE surface_type = ? AND surface_id = ?'
  ).run(surfaceType, surfaceId)
}
