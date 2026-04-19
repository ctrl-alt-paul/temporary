/**
 * @module creditsDailyRollupJob
 * Daily rollup of credits_snapshots → credits_daily. Mirrors the
 * ledgerPruner tick pattern: hourly setInterval + watermark in
 * dex_settings, idempotent summariseDailyIntoRollup() doing the work.
 * That way a missed run (server restart) catches up within a day without
 * needing a cron library.
 *
 * Spec: docs/dex/phase-e/11-credits-attribution.md §4 (retention rollup),
 *       docs/dex/phase-e/slice-04-credits.md §5 (nightly scheduler hook).
 */
import * as forecast from './creditsForecastService.js'
import * as settings from './dex/settingsService.js'

const SETTING_LAST_RUN = 'credits_daily_last_run_at'
const MIN_HOURS_BETWEEN_RUNS = 20
const TICK_MS = 60 * 60 * 1000

let intervalHandle = null

/** Run the summariser now for yesterday's date. Safe to call manually. */
export function runNow() {
  const summary = forecast.summariseDailyIntoRollup({ deleteOldSnapshots: true })
  settings.set(SETTING_LAST_RUN, new Date().toISOString())
  return summary
}

export function start() {
  if (intervalHandle) return
  try { maybeTick() } catch (err) { console.error('[CreditsDailyRollup] initial tick failed:', err.message) }
  intervalHandle = setInterval(() => {
    try { maybeTick() } catch (err) { console.error('[CreditsDailyRollup] tick failed:', err.message) }
  }, TICK_MS)
  if (intervalHandle.unref) intervalHandle.unref()
}

export function stop() {
  if (intervalHandle) clearInterval(intervalHandle)
  intervalHandle = null
}

function maybeTick() {
  const last = settings.get(SETTING_LAST_RUN, null)
  if (last) {
    const hours = (Date.now() - new Date(last).getTime()) / (60 * 60 * 1000)
    if (hours < MIN_HOURS_BETWEEN_RUNS) return
  }
  const summary = runNow()
  console.log(
    `[CreditsDailyRollup] rolled up ${summary.providers_rolled_up} provider(s) for ${summary.date}`
    + `, deleted ${summary.snapshots_deleted} snapshot(s) (retention=${summary.retention_days}d)`,
  )
}
