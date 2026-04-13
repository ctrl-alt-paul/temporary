/**
 * Chat Settings service — per-surface context injection settings.
 * Controls threshold (hours before full re-injection) and turn refresh count
 * (periodic instruction reminder interval) for Ideas Lab and Project Chat.
 */
import { randomUUID } from 'node:crypto'
import * as chatSettingsRepo from '../repos/chatSettingsRepo.js'

const DEFAULTS = {
  threshold_hours: 1.0,
  turn_refresh_count: 15,
}

const VALID_SURFACE_TYPES = ['ideas', 'project']

// ─── Read ───────────────────────────────────────────────────────────────

/**
 * Get chat settings for a surface, with defaults applied.
 * @param {'ideas'|'project'} surfaceType
 * @param {string} surfaceId - idea_id or project_id
 * @returns {{ threshold_hours: number, turn_refresh_count: number }}
 */
export function getSettings(surfaceType, surfaceId) {
  const row = chatSettingsRepo.findBySurface(surfaceType, surfaceId)
  return {
    threshold_hours: row?.threshold_hours ?? DEFAULTS.threshold_hours,
    turn_refresh_count: row?.turn_refresh_count ?? DEFAULTS.turn_refresh_count,
  }
}

// ─── Write ──────────────────────────────────────────────────────────────

/**
 * Upsert chat settings for a surface.
 * @param {'ideas'|'project'} surfaceType
 * @param {string} surfaceId
 * @param {{ threshold_hours?: number, turn_refresh_count?: number }} updates
 * @returns {{ threshold_hours: number, turn_refresh_count: number }}
 */
export function updateSettings(surfaceType, surfaceId, updates) {
  if (!VALID_SURFACE_TYPES.includes(surfaceType)) {
    throw new Error(`Invalid surface_type: ${surfaceType}`)
  }

  const current = getSettings(surfaceType, surfaceId)

  const thresholdHours = updates.threshold_hours !== undefined
    ? Math.max(0.1, Number(updates.threshold_hours) || DEFAULTS.threshold_hours)
    : current.threshold_hours

  const turnRefreshCount = updates.turn_refresh_count !== undefined
    ? Math.max(1, Math.round(Number(updates.turn_refresh_count) || DEFAULTS.turn_refresh_count))
    : current.turn_refresh_count

  chatSettingsRepo.upsert({
    id: randomUUID(),
    surface_type: surfaceType,
    surface_id: surfaceId,
    threshold_hours: thresholdHours,
    turn_refresh_count: turnRefreshCount,
  })

  return { threshold_hours: thresholdHours, turn_refresh_count: turnRefreshCount }
}
