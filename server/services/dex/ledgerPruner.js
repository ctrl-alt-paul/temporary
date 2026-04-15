/**
 * @module dex/ledgerPruner
 * Daily cleanup of old audit_log rows. Retention days read from
 * dex_settings['ledger_retention_days'] (default 90). Pinned rows survive.
 *
 * Runs on an hourly tick — prunes if it's been >20h since the last prune
 * (cheap idempotent check). That way a missed run (server restart) still
 * catches up within a day without needing a cron library.
 *
 * Spec: docs/dex/04-tools-and-ledger.md §3.4, docs/dex/08f-must-build-endpoints.md §8
 */
import { getDb } from '../../db/sqlite.js'
import * as settings from './settingsService.js'

const SETTING_LAST_PRUNE = 'ledger_last_prune_at'
const MIN_HOURS_BETWEEN_PRUNES = 20

let intervalHandle = null

/**
 * Run the pruner now. Returns a summary. Safe to call manually.
 */
export function pruneNow() {
  const retentionDays = Math.max(1, Number(settings.get('ledger_retention_days', 90)) || 90)
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString()

  const db = getDb()
  const res = db.prepare(
    `DELETE FROM audit_log
      WHERE pinned = 0
        AND created_at < ?
        AND (reverted_at IS NOT NULL OR output_json IS NOT NULL)`
  ).run(cutoff)

  settings.set(SETTING_LAST_PRUNE, new Date().toISOString())
  return { deleted: res.changes, cutoff, retention_days: retentionDays }
}

/**
 * Start the hourly tick. Called from server startup.
 */
export function start() {
  if (intervalHandle) return
  // Run immediately once, then hourly
  try { maybeTick() } catch (err) { console.error('[LedgerPruner] initial tick failed:', err.message) }
  intervalHandle = setInterval(() => {
    try { maybeTick() } catch (err) { console.error('[LedgerPruner] tick failed:', err.message) }
  }, 60 * 60 * 1000)
  if (intervalHandle.unref) intervalHandle.unref()
}

export function stop() {
  if (intervalHandle) clearInterval(intervalHandle)
  intervalHandle = null
}

function maybeTick() {
  const last = settings.get(SETTING_LAST_PRUNE, null)
  if (last) {
    const hours = (Date.now() - new Date(last).getTime()) / (60 * 60 * 1000)
    if (hours < MIN_HOURS_BETWEEN_PRUNES) return
  }
  const summary = pruneNow()
  console.log(`[LedgerPruner] pruned ${summary.deleted} rows older than ${summary.retention_days}d`)
}
