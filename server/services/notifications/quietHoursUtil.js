/**
 * @module notifications/quietHoursUtil
 * Shared quiet-hours evaluator. Extracted so every Telegram delivery path
 * can enforce it — previously only the dispatcher checked, leaving
 * direct telegramSender.sendNotification calls to bypass CEO-configured
 * quiet hours (Gloworm bug 17).
 *
 * Reads global preferences from the notification_preferences table.
 * Severity 'critical' always bypasses the quiet-hours hold.
 */
import { getDb } from '../../db/sqlite.js'

/**
 * @typedef {Object} QuietHoursConfig
 * @property {string} start  "HH:MM"
 * @property {string} end    "HH:MM"
 * @property {string} [tz]   IANA timezone, defaults to Australia/Brisbane
 */

/**
 * Evaluate a specific quiet-hours config against "now". Safe for missing
 * fields — returns false when the config is null/incomplete.
 *
 * @param {QuietHoursConfig|null|undefined} qh
 * @param {Date} [nowDate]
 * @returns {boolean}
 */
export function isInQuietHours(qh, nowDate = new Date()) {
  if (!qh?.start || !qh?.end) return false
  const tz = qh.tz || 'Australia/Brisbane'
  try {
    const now = nowDate.toLocaleTimeString('en-AU', {
      timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit',
    })
    const { start, end } = qh
    // Handle overnight range (e.g. 22:00 → 07:00 rolls over midnight)
    if (start > end) return now >= start || now < end
    return now >= start && now < end
  } catch {
    return false
  }
}

/**
 * Pull the global quiet-hours config from notification_preferences. Returns
 * null when no row / no quiet_hours_json is set.
 *
 * @returns {QuietHoursConfig|null}
 */
export function getGlobalQuietHours() {
  try {
    const row = getDb().prepare(
      `SELECT quiet_hours_json FROM notification_preferences WHERE scope='global' LIMIT 1`,
    ).get()
    if (!row?.quiet_hours_json) return null
    try { return JSON.parse(row.quiet_hours_json) } catch { return null }
  } catch {
    return null
  }
}

/**
 * High-level decision: should this Telegram delivery be held for quiet hours?
 * Critical severity always passes through.
 *
 * @param {'info'|'warn'|'error'|'critical'} [severity]
 * @returns {boolean}
 */
export function shouldHoldForQuietHours(severity = 'info') {
  if (severity === 'critical') return false
  const qh = getGlobalQuietHours()
  return isInQuietHours(qh)
}
