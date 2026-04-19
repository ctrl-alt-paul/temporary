/**
 * @module creditsForecastService
 * Linear forecast + velocity computation over credits_snapshots time-series.
 * Thin data (< 3 samples) returns confidence='low' and velocity=null; callers
 * (budgetGate) treat low confidence as "allow but don't auto-block" during
 * the bootstrap period.
 *
 * Spec: docs/dex/05-safety-and-budget.md §3, docs/dex/08g-budget-gate.md §4,
 *       docs/dex/phase-e/11-credits-attribution.md §4–§5 (retention + projectAt)
 */
import { getDb } from '../db/sqlite.js'
import * as settings from './dex/settingsService.js'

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

// ─── Daily rollup (phase-e §11 §4) ─────────────────────────────────────────

/**
 * Summarise one UTC day's snapshots into the credits_daily rollup.
 * Idempotent per (date, provider): re-running upserts the same stats. If
 * `deleteOldSnapshots` is true AND `credits_snapshot_retention_days > 0`,
 * also deletes raw snapshots older than the retention cutoff.
 *
 * @param {Object} [opts]
 * @param {string} [opts.date]                 UTC YYYY-MM-DD; default = yesterday
 * @param {boolean} [opts.deleteOldSnapshots]  default true (opt-out via false)
 * @returns {{ date, providers_rolled_up: number, snapshots_deleted: number,
 *             retention_days: number | null }}
 */
export function summariseDailyIntoRollup(opts = {}) {
  const date = opts.date || yesterdayUtc()
  const deleteOldSnapshots = opts.deleteOldSnapshots !== false

  const db = getDb()
  const rangeStart = `${date}T00:00:00.000Z`
  const rangeEnd = `${date}T23:59:59.999Z`

  const rows = db.prepare(
    `SELECT provider,
            AVG(utilization_pct) AS avg_u,
            MIN(utilization_pct) AS min_u,
            MAX(utilization_pct) AS max_u,
            SUM(cost_usd_today)  AS total_cost,
            COUNT(*)             AS snapshots
       FROM credits_snapshots
      WHERE fetch_ok = 1
        AND captured_at >= ?
        AND captured_at <= ?
        AND utilization_pct IS NOT NULL
      GROUP BY provider`,
  ).all(rangeStart, rangeEnd)

  const upsert = db.prepare(
    `INSERT INTO credits_daily
       (date, provider, avg_utilization_pct, min_utilization_pct,
        max_utilization_pct, total_cost_usd, snapshots_counted)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date, provider) DO UPDATE SET
       avg_utilization_pct = excluded.avg_utilization_pct,
       min_utilization_pct = excluded.min_utilization_pct,
       max_utilization_pct = excluded.max_utilization_pct,
       total_cost_usd      = excluded.total_cost_usd,
       snapshots_counted   = excluded.snapshots_counted`,
  )

  const txn = db.transaction(batch => {
    for (const r of batch) {
      upsert.run(
        date, r.provider,
        r.avg_u ?? null, r.min_u ?? null, r.max_u ?? null,
        r.total_cost ?? null, r.snapshots ?? 0,
      )
    }
  })
  txn(rows)

  const result = {
    date,
    providers_rolled_up: rows.length,
    snapshots_deleted: 0,
    retention_days: null,
  }

  if (deleteOldSnapshots) {
    const retentionDays = Number(settings.get('credits_snapshot_retention_days', 90)) || 0
    result.retention_days = retentionDays
    if (retentionDays > 0) {
      const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString()
      const res = db.prepare(
        `DELETE FROM credits_snapshots WHERE captured_at < ?`,
      ).run(cutoff)
      result.snapshots_deleted = res.changes
    }
  }

  return result
}

// ─── Internals ─────────────────────────────────────────────────────────────

function yesterdayUtc() {
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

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
