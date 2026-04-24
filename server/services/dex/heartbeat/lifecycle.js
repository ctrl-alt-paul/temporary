// Heartbeat lifecycle — boot/shutdown + sleep/wake + tick scheduling.
//
// On start:
//   1. Run reconcile + refreshCounts once + set initial status.
//   2. Seed lastEventCheck cursor.
//   3. Spin three intervals: fast tick (5s), reconcile (5min), slow tick (30min).
// On stop: clear all intervals and flag state.status='stopped'.
// Sleep/wake mutate the dex_sleep_until setting; fastTick honours it.

import * as settings from '../settingsService.js'
import * as summarisationService from '../summarisationService.js'
import { state, refreshCounts, resolveStatus, isSleeping } from './state.js'
import { fastTick, initLastEventCheck } from './fastTick.js'
import { reconcileSystemMonitors, repairBrokenProjects, reconcileOrphanTasks } from './reconcile.js'

function getFastTickMs() { return settings.get('heartbeat_event_poll_sec', 5) * 1000 }
function getReconcileMs() { return settings.get('heartbeat_reconcile_min', 5) * 60 * 1000 }

let fastTickHandle = null
let reconcileHandle = null
let slowTickHandle = null

export function start() {
  if (fastTickHandle) return

  // Initial reconcile + state build
  try {
    reconcileSystemMonitors()
    refreshCounts()
    state.status = resolveStatus()
  } catch (err) { console.error('[Heartbeat] init failed:', err.message) }

  initLastEventCheck()

  fastTickHandle = setInterval(() => {
    try { fastTick() } catch (err) { console.error('[Heartbeat] fast tick error:', err.message) }
  }, getFastTickMs())
  if (fastTickHandle.unref) fastTickHandle.unref()

  reconcileHandle = setInterval(() => {
    try { reconcileSystemMonitors() } catch (err) { console.error('[Heartbeat] reconcile error:', err.message) }
    try { repairBrokenProjects() } catch (err) { console.error('[Heartbeat] repair check error:', err.message) }
    // L10: orphan materialisation tick. Async → IIFE so it doesn't block
    // the sibling ticks if propose_plan hangs on a slow project. Not called
    // from start() deliberately — avoids amplifying a startup bug into
    // mass-materialisation before the service is fully warm.
    ;(async () => {
      try { await reconcileOrphanTasks() }
      catch (err) { console.error('[Heartbeat] orphan reconcile error:', err.message) }
    })()
  }, getReconcileMs())
  if (reconcileHandle.unref) reconcileHandle.unref()

  // Slow tick: notes compaction check (runs every 30m, actual compaction cadence controlled by setting)
  slowTickHandle = setInterval(() => {
    try { summarisationService.checkAndCompact() } catch (err) { console.error('[Heartbeat] slow tick error:', err.message) }
  }, 30 * 60 * 1000)
  if (slowTickHandle.unref) slowTickHandle.unref()

  console.log('[Heartbeat] Started — fast tick 5s, reconcile 5m, slow tick 30m')
}

export function stop() {
  if (fastTickHandle) clearInterval(fastTickHandle)
  if (reconcileHandle) clearInterval(reconcileHandle)
  if (slowTickHandle) clearInterval(slowTickHandle)
  fastTickHandle = null
  slowTickHandle = null
  reconcileHandle = null
  state.status = 'stopped'
}

/**
 * Put Dex to sleep for a duration. Unlike STOP, sleep:
 * - Doesn't block the toolbelt (CEO can still invoke manually)
 * - Only pauses proactive heartbeat actions + monitor firing
 * - Auto-wakes when duration expires
 * - STOP still works during sleep (emergency override)
 */
export function sleep(durationMinutes) {
  const until = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString()
  settings.set('dex_sleep_until', until)
  state.status = 'sleeping'
  return { sleeping: true, until, duration_minutes: durationMinutes }
}

export function wake() {
  settings.set('dex_sleep_until', null)
  state.status = 'watching'
  return { sleeping: false }
}

// Re-export for the public surface — keeps barrel cleaner.
export { isSleeping }
