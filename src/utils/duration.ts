// Duration formatters for elapsed-time display on running/completed work.
// Pure functions; no React, no side effects. Used by useElapsedTime hook and
// any static-duration renderer (history view, completed block labels).

/**
 * Format a duration in seconds as a compact human string.
 * Rules: <1m → "Xs" · <1h → "Xm Ys" · ≥1h → "Xh Ym".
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
  return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`
}

/**
 * Compute elapsed seconds between an ISO start timestamp and a reference time.
 * Returns null if startedAt is null/invalid. Used by useElapsedTime and any
 * server-driven elapsed display where we don't need live ticking.
 */
export function elapsedSeconds(startedAt: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!startedAt) return null
  const startMs = new Date(startedAt).getTime()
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
