/**
 * @module dex/settingsService
 * Small JSON KV store backed by the dex_settings table. Holds Dex-wide flags
 * (dex_state for STOP, ledger_retention_days, danger_zone_allowlist, etc.).
 * runtime_config in this repo is a projects column, not a KV table — Phase B
 * introduced dex_settings in migration 061 specifically for this purpose.
 *
 * Spec: docs/dex/08h-stop-and-safety.md §2
 */
import { getDb } from '../../db/sqlite.js'

/** @type {Map<string, Array<(value:any)=>void>>} */
const subscribers = new Map()

/**
 * Get a setting by key. Returns parsed JSON value or defaultValue when absent
 * or unparseable.
 */
export function get(key, defaultValue = null) {
  const row = getDb().prepare('SELECT value_json FROM dex_settings WHERE key = ?').get(key)
  if (!row) return defaultValue
  try {
    const parsed = JSON.parse(row.value_json)
    return parsed === null ? defaultValue : parsed
  } catch {
    return defaultValue
  }
}

/**
 * Set a setting. Upserts the row, bumps updated_at, fires subscribers for this key.
 */
export function set(key, value) {
  const json = JSON.stringify(value)
  getDb().prepare(
    `INSERT INTO dex_settings (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  ).run(key, json)
  notify(key, value)
  return value
}

/**
 * Subscribe to changes for a key. Returns an unsubscribe function. In-process
 * only (single-server assumption).
 */
export function subscribe(key, callback) {
  if (!subscribers.has(key)) subscribers.set(key, [])
  subscribers.get(key).push(callback)
  return () => {
    const arr = subscribers.get(key) || []
    const idx = arr.indexOf(callback)
    if (idx !== -1) arr.splice(idx, 1)
  }
}

function notify(key, value) {
  const arr = subscribers.get(key)
  if (!arr) return
  for (const cb of arr) {
    try { cb(value) } catch (err) { console.error(`[dexSettings] subscriber for "${key}" threw:`, err.message) }
  }
}

/** List all keys + values for debug / settings UI. */
export function listAll() {
  const rows = getDb().prepare('SELECT key, value_json, updated_at FROM dex_settings ORDER BY key').all()
  return rows.map(r => {
    let value
    try { value = JSON.parse(r.value_json) } catch { value = null }
    return { key: r.key, value, updated_at: r.updated_at }
  })
}
