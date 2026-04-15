// Duration formatters for elapsed-time display on running/completed work.
// Pure functions; no React, no side effects. Used by useElapsedTime hook and
// any static-duration renderer (history view, completed block labels).

/**
 * Format a duration in seconds as a compact human string.
 * Rules: <1m → "Xs" · <1h → "Xm Ys" · <1d → "Xh Ym" · ≥1d → "Xd Yh".
 * Negative input clamps to 0. Non-finite input returns empty string.
 */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return ''
  const secs = Math.max(0, Math.floor(totalSeconds))
  if (secs < 60) return `${secs}s`
  const minutes = Math.floor(secs / 60)
  const rem = secs % 60
  if (minutes < 60) return rem > 0 ? `${minutes}m ${rem}s` : `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const remMin = minutes % 60
  if (hours < 24) return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`
  const days = Math.floor(hours / 24)
  const remHours = hours % 24
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`
}

/**
 * Parse a timestamp from the API. Handles two formats:
 *   - ISO 8601 with T + Z/offset (e.g. "2026-04-15T07:44:15Z") — modern preferred
 *   - SQLite default ("YYYY-MM-DD HH:MM:SS", no T, no offset) — treated as UTC since
 *     SQLite's `datetime('now')` writes UTC. Without this, browsers parse as local
 *     time and elapsed values are off by the local TZ offset.
 * Returns NaN if input is unparseable so callers can guard with isFinite.
 */
export function parseServerTimestamp(input: string): number {
  // Detect SQLite format: "YYYY-MM-DD HH:MM:SS" (optionally with milliseconds), no T, no Z/offset
  const sqliteMatch = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(input)
  if (sqliteMatch) {
    return Date.parse(`${sqliteMatch[1]}T${sqliteMatch[2]}Z`)
  }
  return Date.parse(input)
}

/**
 * Compute elapsed seconds between a server-stored start timestamp and a reference time.
 * Returns null if startedAt is null/invalid. Tolerant of SQLite-format timestamps
 * (treated as UTC) per parseServerTimestamp.
 */
export function elapsedSeconds(startedAt: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!startedAt) return null
  const startMs = parseServerTimestamp(startedAt)
  if (!Number.isFinite(startMs)) return null
  return Math.max(0, Math.floor((nowMs - startMs) / 1000))
}

/**
 * Delta between actual and estimated duration, as a signed minute value.
 * Positive = over estimate, negative = under. Returns null if either input missing.
 */
export function durationDeltaMinutes(
  actualSec: number | null | undefined,
  estimateMin: number | null | undefined,
): number | null {
  if (actualSec == null || estimateMin == null) return null
  const actualMin = actualSec / 60
  return Math.round(actualMin - estimateMin)
}
