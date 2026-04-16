/**
 * @module dex/heartbeatService
 * The continuous supervisor loop that makes Dex proactive. Runs on two
 * cadences:
 *   - Fast tick (5s): event detection via audit_log polling — catches task
 *     completed/failed, gate pending, deliverable ready within seconds.
 *   - Slow tick (30s): delegated to monitorService.tick() for condition-based
 *     monitors (stalled tasks, credits, project completion, gate readiness).
 *
 * On each fast tick the heartbeat:
 *   1. Checks dex_state — if stopped, skips actions but still updates timestamp.
 *   2. Checks sleep state — if sleeping, skips actions but still updates timestamp.
 *   3. Polls audit_log for new interesting events since last check.
 *   4. For each event, applies rules (auto-retry, notify, escalate).
 *   5. Updates heartbeat state (running count, approvals, failures, last_check).
 *
 * Also reconciles "system monitors" — ensures every active (non-manual)
 * project has task_failure + stalled_task + gate_ready monitors. Runs
 * reconciliation on boot and every 5 minutes.
 *
 * Spec: docs/dex/02-dex-hq-ui-spec.md §6
 */
import { getDb } from '../../db/sqlite.js'
import * as settings from './settingsService.js'
import * as monitorService from './monitorService.js'
import * as approvalsService from './approvalsService.js'
import * as summarisationService from './summarisationService.js'

// Read intervals from dex_settings at runtime (configurable via /dex/settings)
function getFastTickMs() { return settings.get('heartbeat_event_poll_sec', 5) * 1000 }
function getReconcileMs() { return settings.get('heartbeat_reconcile_min', 5) * 60 * 1000 }
function getStallThresholdMin() { return settings.get('heartbeat_stall_scan_min', 60) }

let fastTickHandle = null
let reconcileHandle = null
let slowTickHandle = null
let lastEventCheck = null

// ─── State (read by /api/dex/heartbeat) ────────────────────────────────────

const state = {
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

// ─── Lifecycle ─────────────────────────────────────────────────────────────

export function start() {
  if (fastTickHandle) return

  // Initial reconcile + state build
  try {
    reconcileSystemMonitors()
    refreshCounts()
    state.status = resolveStatus()
  } catch (err) { console.error('[Heartbeat] init failed:', err.message) }

  lastEventCheck = new Date().toISOString()

  fastTickHandle = setInterval(() => {
    try { fastTick() } catch (err) { console.error('[Heartbeat] fast tick error:', err.message) }
  }, getFastTickMs())
  if (fastTickHandle.unref) fastTickHandle.unref()

  reconcileHandle = setInterval(() => {
    try { reconcileSystemMonitors() } catch (err) { console.error('[Heartbeat] reconcile error:', err.message) }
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

// ─── Fast tick (5s) ────────────────────────────────────────────────────────

function fastTick() {
  const now = new Date().toISOString()
  state.last_check = now
  state.status = resolveStatus()

  // Always refresh counts — even when sleeping/stopped, so UI has fresh data
  refreshCounts()

  const dexState = settings.get('dex_state', null)
  const sleepUntil = settings.get('dex_sleep_until', null)
  const isSleeping = sleepUntil && new Date(sleepUntil).getTime() > Date.now()
  const isStopped = !!dexState

  // Auto-wake from sleep if duration elapsed
  if (sleepUntil && !isSleeping) {
    settings.set('dex_sleep_until', null)
  }

  // If stopped or sleeping, don't take proactive actions — but still track
  if (isStopped || isSleeping) return

  // Release any Telegram notifications held during quiet hours (09b §11)
  try {
    import('../notificationDispatcher.js').then(d => d.releaseQuietHoursHeld()).catch(() => {})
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

// ─── Event detection ───────────────────────────────────────────────────────

function pollNewEvents(since) {
  if (!since) return []
  return getDb().prepare(`
    SELECT id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at
    FROM audit_log
    WHERE created_at > ?
      AND event_type IN (
        'TASK_COMPLETED', 'TASK_FAILED', 'TASK_STATUS_CHANGED',
        'GATE_ADVANCE_REQUESTED', 'DELIVERABLE_CREATED',
        'TASK_VALIDATION_PASSED', 'TASK_VALIDATION_FAILED'
      )
    ORDER BY created_at ASC
    LIMIT 50
  `).all(since)
}

async function handleEvent(evt) {
  switch (evt.event_type) {
    case 'TASK_FAILED':
    case 'TASK_STATUS_CHANGED': {
      // Check if task went to blocked — potential auto-retry candidate
      const meta = safeJson(evt.metadata_json)
      if (meta?.to === 'blocked' || evt.event_type === 'TASK_FAILED') {
        // Log as an activity note so Dex remembers what happened
        emitHeartbeatNote(evt.project_id, `Task failed: ${evt.message}`)
      }
      break
    }
    case 'TASK_COMPLETED':
    case 'TASK_VALIDATION_PASSED': {
      // Task done — check if gate is now ready
      if (evt.project_id) {
        emitHeartbeatNote(evt.project_id, `Task completed: ${evt.message}`)
      }
      break
    }
    case 'GATE_ADVANCE_REQUESTED': {
      emitHeartbeatNote(evt.project_id, `Gate advance requested: ${evt.message}`)
      break
    }
    case 'DELIVERABLE_CREATED': {
      emitHeartbeatNote(evt.project_id, `Deliverable ready for review: ${evt.message}`)
      break
    }
  }
}

function emitHeartbeatNote(projectId, message) {
  // Lightweight — append a memory note so Dex can reference recent events.
  // Full notification dispatch (spec 06) would go here when built.
  try {
    import('./memoryService.js').then(m => {
      if (projectId) m.appendProjectNote({ project_id: projectId, body: `[heartbeat] ${message}` })
    }).catch(() => {})
  } catch { /* non-fatal */ }
}

// ─── Count refresh ─────────────────────────────────────────────────────────

function refreshCounts() {
  const db = getDb()
  try {
    state.running_jobs = db.prepare(
      `SELECT COUNT(*) as n FROM work_queue WHERE status = 'running'`
    ).get()?.n || 0
  } catch { state.running_jobs = 0 }

  try {
    state.pending_approvals = db.prepare(
      `SELECT COUNT(*) as n FROM audit_log
        WHERE event_type = 'dex_approval_queued'
          AND json_extract(output_json, '$.status') = 'pending'`
    ).get()?.n || 0
  } catch { state.pending_approvals = 0 }

  try {
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    state.failures_today = db.prepare(
      `SELECT COUNT(*) as n FROM audit_log
        WHERE event_type IN ('TASK_FAILED', 'TASK_STATUS_CHANGED')
          AND created_at >= ?
          AND (message LIKE '%blocked%' OR message LIKE '%failed%')`
    ).get(todayStart.toISOString())?.n || 0
  } catch { state.failures_today = 0 }

  try {
    state.active_projects = db.prepare(
      `SELECT COUNT(*) as n FROM projects
        WHERE status = 'active' AND dex_autonomy_mode != 'manual'`
    ).get()?.n || 0
  } catch { state.active_projects = 0 }

  try {
    state.active_monitors = db.prepare(
      `SELECT COUNT(*) as n FROM dex_monitors WHERE status = 'active'`
    ).get()?.n || 0
  } catch { state.active_monitors = 0 }
}

// ─── System monitor reconciliation ─────────────────────────────────────────

/**
 * Ensure every non-manual project has the standard set of system monitors.
 * Idempotent: checks for existing monitors by label prefix before creating.
 */
function reconcileSystemMonitors() {
  const db = getDb()
  const projects = db.prepare(
    `SELECT id, name, dex_autonomy_mode FROM projects
      WHERE status = 'active' AND dex_autonomy_mode != 'manual'`
  ).all()

  const existingMonitors = db.prepare(
    `SELECT project_id, kind, label FROM dex_monitors
      WHERE status = 'active' AND label LIKE '[system]%'`
  ).all()

  const existingSet = new Set(existingMonitors.map(m => `${m.project_id}:${m.kind}`))

  const systemMonitorDefs = [
    {
      kind: 'task_failure',
      condition: {},
      fires_on: 'every_match',
      actionTemplate: (projId) => ({
        type: 'invoke_tool',
        tool: 'send_notification',
        input: { message: `Task failed in project — check and retry or escalate`, project_id: projId, severity: 'warn' },
      }),
    },
    {
      kind: 'stalled_task',
      condition: { stall_minutes: getStallThresholdMin() },
      fires_on: 'every_match',
      actionTemplate: (projId) => ({
        type: 'invoke_tool',
        tool: 'send_notification',
        input: { message: `Stalled task detected (no update in ${getStallThresholdMin()}m) — investigate`, project_id: projId, severity: 'warn' },
      }),
    },
    {
      kind: 'gate_ready',
      condition: {},
      fires_on: 'every_match',
      actionTemplate: (projId) => ({
        type: 'invoke_tool',
        tool: 'send_notification',
        input: { message: `Gate is ready to advance — review and approve`, project_id: projId, severity: 'info' },
      }),
    },
  ]

  let created = 0
  for (const proj of projects) {
    for (const def of systemMonitorDefs) {
      const key = `${proj.id}:${def.kind}`
      if (existingSet.has(key)) continue

      monitorService.create({
        kind: def.kind,
        project_id: proj.id,
        condition: def.condition,
        action: def.actionTemplate(proj.id),
        fires_on: def.fires_on,
        label: `[system] ${def.kind} for ${proj.name}`,
        created_by: 'heartbeat',
      })
      created++
    }
  }

  // Clean up monitors for projects that went back to manual
  const manualProjects = db.prepare(
    `SELECT id FROM projects WHERE dex_autonomy_mode = 'manual' AND status = 'active'`
  ).all().map(p => p.id)

  for (const projId of manualProjects) {
    const stale = db.prepare(
      `SELECT id FROM dex_monitors
        WHERE project_id = ? AND status = 'active' AND label LIKE '[system]%'`
    ).all(projId)
    for (const m of stale) {
      monitorService.cancel(m.id)
    }
  }

  if (created > 0) console.log(`[Heartbeat] Reconciled: created ${created} system monitors`)
}

// ─── Sleep ─────────────────────────────────────────────────────────────────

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

export function isSleeping() {
  const until = settings.get('dex_sleep_until', null)
  return until && new Date(until).getTime() > Date.now()
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function resolveStatus() {
  const dexState = settings.get('dex_state', null)
  if (dexState) return 'stopped'
  if (isSleeping()) return 'sleeping'
  return 'watching'
}

function safeJson(s) { if (!s) return null; try { return JSON.parse(s) } catch { return null } }
