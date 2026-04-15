/**
 * @module creditsForecastService
 * Linear forecast + velocity computation over credits_snapshots time-series.
 * Thin data (< 3 samples) returns confidence='low' and velocity=null; callers
 * (budgetGate) treat low confidence as "allow but don't auto-block" during
 * the bootstrap period.
 *
 * Spec: docs/dex/05-safety-and-budget.md §3, docs/dex/08g-budget-gate.md §4
 */
import { getDb } from '../db/sqlite.js'

const VELOCITY_WINDOW_HOURS = 1
const FALLBACK_WINDOWS = [2, 4]   // tried in order when primary window has <3 samples

/**
 * @typedef {Object} Forecast
 * @property {string} provider
 * @property {string|null} window_label
 * @property {number|null} current_pct
 * @property {number|null} velocity_pct_per_hour
 * @property {number|null} forecast_next_hour_pct
 * @property {number|null} forecast_next_24h_pct
 * @property {string|null} eta_to_throttle_85
 * @property {string|null} eta_to_stop_95
 * @property {string|null} resets_at
 * @property {'high'|'medium'|'low'} confidence
 * @property {string|null} latest_captured_at
 * @property {number} samples_used
 */

export function computeForecast(provider, windowLabel = null) {
  const latest = latestSnapshot(provider, windowLabel)
  if (!latest) {
    return { provider, window_label: windowLabel, confidence: 'low', current_pct: null, velocity_pct_per_hour: null, forecast_next_hour_pct: null, forecast_next_24h_pct: null, eta_to_throttle_85: null, eta_to_stop_95: null, resets_at: null, latest_captured_at: null, samples_used: 0 }
  }

  let velocity = null
  let samplesUsed = 0
  let confidence = 'low'

  for (const hours of [VELOCITY_WINDOW_HOURS, ...FALLBACK_WINDOWS]) {
    const v = computeVelocity(provider, windowLabel, hours)
    if (v && v.samples >= 3) {
      velocity = v.slope
      samplesUsed = v.samples
      confidence = v.varianceRatio < 0.2 && hours === VELOCITY_WINDOW_HOURS ? 'high'
                 : v.varianceRatio < 0.4 ? 'medium'
                 : 'low'
      break
    }
  }

  const currentPct = typeof latest.utilization_pct === 'number' ? latest.utilization_pct : null
  const f1h = currentPct !== null && velocity !== null ? currentPct + velocity * 1 : null
  const f24h = currentPct !== null && velocity !== null ? currentPct + velocity * 24 : null

  const etaTo = (threshold) => {
    if (currentPct === null || velocity === null || velocity <= 0) return null
    if (currentPct >= threshold) return 'already_reached'
    const hoursToGo = (threshold - currentPct) / velocity
    return new Date(Date.now() + hoursToGo * 60 * 60 * 1000).toISOString()
  }

  return {
    provider, window_label: windowLabel,
    current_pct: currentPct,
    velocity_pct_per_hour: velocity,
    forecast_next_hour_pct: f1h,
    forecast_next_24h_pct: f24h,
    eta_to_throttle_85: etaTo(85),
    eta_to_stop_95: etaTo(95),
    resets_at: latest.resets_at || null,
    latest_captured_at: latest.captured_at,
    confidence,
    samples_used: samplesUsed,
  }
}

/** Latest successful snapshot for a (provider, window). */
export function latestSnapshot(provider, windowLabel = null) {
  const sql = windowLabel
    ? `SELECT * FROM credits_snapshots WHERE provider = ? AND window_label = ? AND fetch_ok = 1 ORDER BY captured_at DESC LIMIT 1`
    : `SELECT * FROM credits_snapshots WHERE provider = ? AND window_label IS NULL AND fetch_ok = 1 ORDER BY captured_at DESC LIMIT 1`
  const args = windowLabel ? [provider, windowLabel] : [provider]
  return getDb().prepare(sql).get(...args) || null
}

/** All current (latest-per-window) snapshots, grouped. */
export function listCurrent() {
  // Latest row per (provider, window_label)
  return getDb().prepare(`
    SELECT s.* FROM credits_snapshots s
     WHERE s.fetch_ok = 1
       AND s.captured_at = (
         SELECT MAX(captured_at) FROM credits_snapshots s2
          WHERE s2.provider = s.provider
            AND COALESCE(s2.window_label,'') = COALESCE(s.window_label,'')
            AND s2.fetch_ok = 1
       )
     ORDER BY provider, window_label
  `).all()
}

export function listHistory({ provider, window_label = null, since = null, limit = 200 } = {}) {
  if (!provider) return []
  const where = ['provider = ?', 'fetch_ok = 1']
  const values = [provider]
  if (window_label) { where.push('window_label = ?'); values.push(window_label) }
  if (since) { where.push('captured_at >= ?'); values.push(since) }
  return getDb().prepare(
    `SELECT * FROM credits_snapshots WHERE ${where.join(' AND ')} ORDER BY captured_at ASC LIMIT ?`
  ).all(...values, Math.min(Number(limit) || 200, 2000))
}

// ─── Internals ─────────────────────────────────────────────────────────────

function computeVelocity(provider, windowLabel, hoursBack) {
  const since = new Date(Date.now() - hoursBack * 60 * 60 * 1000).toISOString()
  const sql = windowLabel
    ? `SELECT captured_at, utilization_pct FROM credits_snapshots
         WHERE provider = ? AND window_label = ? AND fetch_ok = 1
           AND captured_at >= ? AND utilization_pct IS NOT NULL
         ORDER BY captured_at`
    : `SELECT captured_at, utilization_pct FROM credits_snapshots
         WHERE provider = ? AND window_label IS NULL AND fetch_ok = 1
           AND captured_at >= ? AND utilization_pct IS NOT NULL
         ORDER BY captured_at`
  const args = windowLabel ? [provider, windowLabel, since] : [provider, since]
  const rows = getDb().prepare(sql).all(...args)
  if (rows.length < 3) return null

  // Linear regression slope in %/hour
  const t0 = new Date(rows[0].captured_at).getTime()
  const points = rows.map(r => ({
    x: (new Date(r.captured_at).getTime() - t0) / (60 * 60 * 1000),
    y: r.utilization_pct,
  }))
  const n = points.length
  const meanX = points.reduce((s, p) => s + p.x, 0) / n
  const meanY = points.reduce((s, p) => s + p.y, 0) / n
  const num = points.reduce((s, p) => s + (p.x - meanX) * (p.y - meanY), 0)
  const den = points.reduce((s, p) => s + (p.x - meanX) ** 2, 0)
  if (den === 0) return null
  const slope = num / den

  // Variance of y-values → used as confidence heuristic
  const variance = points.reduce((s, p) => s + (p.y - meanY) ** 2, 0) / n
  const varianceRatio = meanY > 0 ? Math.sqrt(variance) / meanY : 1

  return { slope, samples: n, varianceRatio }
}
