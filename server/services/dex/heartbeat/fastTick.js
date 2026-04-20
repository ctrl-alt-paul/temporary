// 5-second heartbeat tick. Responsibilities:
//   1. Refresh dashboard counts + state.status on every tick (even when stopped
//      so the UI stays current).
//   2. Poll audit_log for new events since last check.
//   3. Auto-wake from sleep if the duration has elapsed.
//   4. Release any Telegram notifications held during quiet hours.
//   5. Route each new event through handleEvent unless Dex is stopped/sleeping.

import { getDb } from '../../../db/sqlite.js'
import * as settings from '../settingsService.js'
import { state, refreshCounts, resolveStatus, isSleeping } from './state.js'
import { handleEvent } from './eventHandlers.js'

let lastEventCheck = null

/** Called by lifecycle.start() to seed the polling cursor. */
export function initLastEventCheck(iso = new Date().toISOString()) {
  lastEventCheck = iso
}

export function fastTick() {
  const now = new Date().toISOString()
  state.last_check = now
  state.status = resolveStatus()

  // Always refresh counts — even when sleeping/stopped, so UI has fresh data
  refreshCounts()

  const dexState = settings.get('dex_state', null)
  const sleepUntil = settings.get('dex_sleep_until', null)
  const sleeping = isSleeping()
  const isStopped = !!dexState

  // Auto-wake from sleep if duration elapsed
  if (sleepUntil && !sleeping) {
    settings.set('dex_sleep_until', null)
  }

  // If stopped or sleeping, don't take proactive actions — but still track
  if (isStopped || sleeping) return

  // Release any Telegram notifications held during quiet hours (09b §11)
  try {
    import('../../notificationDispatcher.js').then(d => d.releaseQuietHoursHeld?.()).catch(() => {})
  } catch { /* dispatcher may not be loaded yet */ }

  // Poll for new audit events since last check
  const events = pollNewEvents(lastEventCheck)
  lastEventCheck = now

  for (const evt of events) {
    try { handleEvent(evt) } catch (err) {
      console.warn(`[Heartbeat] event handler error for ${evt.event_type}:`, err.message)
    }
  }
}

function pollNewEvents(since) {
  if (!since) return []
  // audit_log.created_at is SQLite-format ('YYYY-MM-DD HH:MM:SS') but
  // `since` is a JS ISO string (T-separated, ends in Z). Raw lex
  // comparison returns FALSE for any row (' ' < 'T'), so the heartbeat
  // has been silently missing every event. datetime(?) forces SQLite
  // to parse ISO into its native format first.
  return getDb().prepare(`
    SELECT id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at
    FROM audit_log
    WHERE created_at > datetime(?)
      AND event_type IN (
        'TASK_COMPLETED', 'TASK_FAILED', 'TASK_STATUS_CHANGED',
        'GATE_ADVANCE_REQUESTED', 'DELIVERABLE_CREATED',
        'TASK_VALIDATION_PASSED', 'TASK_VALIDATION_FAILED'
      )
    ORDER BY created_at ASC
    LIMIT 50
  `).all(since)
}
