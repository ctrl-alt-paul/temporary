// Heartbeat dashboard state — the object surfaced by /api/dex/heartbeat.
//
// The state singleton is shared across heartbeat/ sub-modules via normal
// ES-module import (one module = one object). Accessors `getState()` and
// `refreshCounts()` are the public API; lifecycle.js and fastTick.js mutate
// `state.status` + `state.last_check` directly.

import { getDb } from '../../../db/sqlite.js'
import * as settings from '../settingsService.js'

export const state = {
  last_check: null,
  running_jobs: 0,
  pending_approvals: 0,
  failures_today: 0,
  active_projects: 0,
  active_monitors: 0,
  status: 'starting',         // 'watching' | 'sleeping' | 'stopped' | 'starting'
}

export function getState() {
  return { ...state }
}

// ─── Status resolution + sleep helpers ─────────────────────────────────────
//
// Live in state.js (not lifecycle.js) so fastTick.js can read them without
// pulling in lifecycle.js — avoids a circular import (lifecycle imports
// fastTick to schedule the loop).

export function isSleeping() {
  const until = settings.get('dex_sleep_until', null)
  return until && new Date(until).getTime() > Date.now()
}

export function resolveStatus() {
  const dexState = settings.get('dex_state', null)
  if (dexState) return 'stopped'
  if (isSleeping()) return 'sleeping'
  return 'watching'
}

/**
 * Recompute every count column on the state object from DB aggregates.
 * Each query is wrapped in try/catch so a single bad table doesn't break
 * the heartbeat UI — missing columns default to 0.
 */
export function refreshCounts() {
  const db = getDb()
  try {
    const scheduledRunning = db.prepare(
      `SELECT COUNT(*) as n FROM work_queue WHERE status = 'running'`,
    ).get()?.n || 0
    const tasksRunning = db.prepare(
      `SELECT COUNT(*) as n FROM tasks WHERE status IN ('in_progress', 'validating', 'manual_in_progress')`,
    ).get()?.n || 0
    state.running_jobs = scheduledRunning + tasksRunning
  } catch { state.running_jobs = 0 }

  try {
    state.pending_approvals = db.prepare(
      `SELECT COUNT(*) as n FROM audit_log
        WHERE event_type = 'dex_approval_queued'
          AND json_extract(output_json, '$.status') = 'pending'`,
    ).get()?.n || 0
  } catch { state.pending_approvals = 0 }

  try {
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    state.failures_today = db.prepare(
      `SELECT COUNT(*) as n FROM audit_log
        WHERE event_type IN ('TASK_FAILED', 'TASK_STATUS_CHANGED')
          AND created_at >= ?
          AND (message LIKE '%blocked%' OR message LIKE '%failed%')`,
    ).get(todayStart.toISOString())?.n || 0
  } catch { state.failures_today = 0 }

  try {
    state.active_projects = db.prepare(
      `SELECT COUNT(*) as n FROM projects
        WHERE status = 'active' AND dex_autonomy_mode != 'manual'`,
    ).get()?.n || 0
  } catch { state.active_projects = 0 }

  try {
    state.active_monitors = db.prepare(
      `SELECT COUNT(*) as n FROM dex_monitors WHERE status = 'active'`,
    ).get()?.n || 0
  } catch { state.active_monitors = 0 }
}
