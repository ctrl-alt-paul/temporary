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
import * as stageSettings from '../stageSettingsService.js'
import * as dangerZoneGate from './gates/dangerZoneGate.js'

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
    try { repairBrokenProjects() } catch (err) { console.error('[Heartbeat] repair check error:', err.message) }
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
  // audit_log.created_at is SQLite-format ('YYYY-MM-DD HH:MM:SS') but
  // `since` is a JS ISO string (T-separated, ends in Z). Raw lex
  // comparison returns FALSE for any row (' ' < 'T'), so the heartbeat
  // has been silently missing every event. datetime(?) forces SQLite
  // to parse ISO into its native format first. Caught during slice-6.5
  // smoke: a supervised-mode deliverable created at 13:32:54 never
  // triggered the Telegram notification path that lives in
  // handleEvent(DELIVERABLE_CREATED → supervised → dispatcher.dispatch).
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

async function handleEvent(evt) {
  const projectId = evt.project_id
  if (!projectId) return

  const mode = getProjectMode(projectId)
  const isActive = mode === 'supervised' || mode === 'autonomous' || mode === 'continuous'

  switch (evt.event_type) {
    case 'TASK_FAILED':
    case 'TASK_STATUS_CHANGED': {
      const meta = safeJson(evt.metadata_json)
      if (meta?.to === 'blocked' || evt.event_type === 'TASK_FAILED') {
        emitHeartbeatNote(projectId, `Task failed: ${evt.message}`)

        // Auto-retry once if project is in active mode
        if (isActive && evt.entity_id) {
          const retryCount = getRetryCount(evt.entity_id)
          if (retryCount < 1) {
            console.log(`[Heartbeat] Auto-retrying failed task ${evt.entity_id} (${mode} mode)`)
            await invokeForProject(projectId, mode, 'retry_task_with_prompt', {
              id: evt.entity_id,
              prompt_suffix: 'Previous attempt failed. Review the error and try a different approach.',
            })
          } else {
            emitHeartbeatNote(projectId, `Task ${evt.entity_id} failed ${retryCount + 1} times — escalating`)
            // Notify via dispatcher (hard escalation)
            try {
              const dispatcher = await import('../notificationDispatcher.js')
              dispatcher.dispatch('TASK_FAILED', {
                project_id: projectId, entity_type: 'task', entity_id: evt.entity_id,
                title: `Task failed ${retryCount + 1} times`, body: evt.message,
              })
            } catch { /* */ }
          }
        }
      }
      break
    }

    case 'TASK_COMPLETED':
    case 'TASK_VALIDATION_PASSED': {
      emitHeartbeatNote(projectId, `Task completed: ${evt.message}`)

      if (isActive) {
        // A task just went to 'done'. Check two things:
        // 1. Is the pipeline paused (was waiting for this deliverable approval)?
        //    If so, resume it so it picks up the next task or finishes the stage.
        // 2. Are all stage tasks done? If so, advance the gate.
        const paused = isPipelinePaused(projectId)
        const allDone = checkAllStageTasksDone(projectId)

        if (paused) {
          // Pipeline was paused waiting for review — resume it
          console.log(`[Heartbeat] Pipeline paused + task done for ${projectId} — resuming (${mode})`)
          emitHeartbeatNote(projectId, 'Resuming pipeline after deliverable approval')
          await invokeForProject(projectId, mode, 'start_pipeline', {
            project_id: projectId,
            from_stage: getCurrentStage(projectId),
          })
        } else if (allDone) {
          // No paused pipeline but all tasks done — advance gate. Tool
          // is registered as `approve_gate`, not `advance_gate`; the
          // latter was the historical name but never made it into the
          // registry. Caught during slice-6.5 smoke audit.
          console.log(`[Heartbeat] All stage tasks done for ${projectId} — attempting gate advance (${mode})`)
          await invokeForProject(projectId, mode, 'approve_gate', { project_id: projectId })
        }
      }
      break
    }

    case 'GATE_ADVANCE_REQUESTED': {
      emitHeartbeatNote(projectId, `Gate advance requested: ${evt.message}`)
      break
    }

    case 'DELIVERABLE_CREATED': {
      const meta = safeJson(evt.metadata_json)
      const deliverableId = evt.entity_id
      const taskId = meta?.task_id

      emitHeartbeatNote(projectId, `Deliverable ready for review: ${evt.message}`)

      if (!isActive || !deliverableId) break

      if (mode === 'autonomous' || mode === 'continuous') {
        // §08 §6 (updated post-Gloworm): three-state stage approval_mode.
        //   auto         → always auto-approve
        //   manual       → auto-approve only when the danger-zone allowlist
        //                  grants approve_deliverable (CEO opted in)
        //   force_manual → always queue CEO, regardless of allowlist
        const stageApproval = taskId
          ? resolveTaskStageApproval(projectId, taskId)
          : { decision: 'auto', reason: 'no_task' }
        if (stageApproval.decision !== 'auto') {
          console.log(`[Heartbeat] Stage approval_mode blocks auto-approve (${stageApproval.reason}) — queueing CEO approval for deliverable ${deliverableId}`)
          try {
            const dispatcher = await import('../notificationDispatcher.js')
            dispatcher.dispatch('DELIVERABLE_CREATED', {
              project_id: projectId,
              entity_type: 'task_deliverable',
              entity_id: deliverableId,
              title: 'Deliverable needs your review',
              body: evt.message || `Stage set to manual approval — CEO review required`,
            })
          } catch { /* non-fatal */ }
          break
        }

        console.log(`[Heartbeat] Auto-approving deliverable ${deliverableId} for task ${taskId} (${mode}, ${stageApproval.reason})`)
        // review_deliverable's validator requires decision='approved'
        // (past tense) — 'approve' silently fails validation and the
        // auto-approve path never completes. Caught during slice-6.5
        // smoke audit.
        const result = await invokeForProject(projectId, mode, 'review_deliverable', {
          id: deliverableId,
          decision: 'approved',
          notes: `Auto-approved by Dex (${mode} mode)`,
        })
        if (result.ok) {
          emitHeartbeatNote(projectId, `Deliverable auto-approved — task marked done`)
        } else {
          emitHeartbeatNote(projectId, `Deliverable auto-approve failed: ${result.error}`)
        }
      } else if (mode === 'supervised') {
        // Supervised: notify CEO that a deliverable needs review.
        // Pipeline is already paused by pipelineExecutor. CEO reviews
        // via the Deliverables section on Project Detail or via
        // notification action. On approval, TASK_COMPLETED fires and
        // the heartbeat resumes the pipeline.
        console.log(`[Heartbeat] Deliverable ${deliverableId} needs CEO review (supervised)`)
        try {
          const dispatcher = await import('../notificationDispatcher.js')
          dispatcher.dispatch('DELIVERABLE_CREATED', {
            project_id: projectId,
            entity_type: 'task_deliverable',
            entity_id: deliverableId,
            title: 'Deliverable needs your review',
            body: evt.message || `A task deliverable is ready for approval`,
          })
        } catch { /* non-fatal */ }
      }
      break
    }
  }
}

/**
 * Invoke a toolbelt tool on behalf of Dex for a project, respecting its mode.
 * In supervised mode, danger-zone tools queue approvals. In autonomous, they execute.
 */
async function invokeForProject(projectId, mode, tool, input) {
  try {
    const { invoke } = await import('./toolbelt.js')
    const result = await invoke(tool, input, {
      actor: 'dex',
      mode,
      projectId,
    })
    if (result.ok) {
      console.log(`[Heartbeat] ${tool} succeeded for project ${projectId}`)
    } else if (result.reason === 'danger_zone') {
      console.log(`[Heartbeat] ${tool} queued approval ${result.queued_approval_id} for project ${projectId}`)
    } else {
      console.warn(`[Heartbeat] ${tool} failed for ${projectId}: ${result.error}`)
    }
    return result
  } catch (err) {
    console.error(`[Heartbeat] ${tool} threw for ${projectId}:`, err.message)
    return { ok: false, error: err.message }
  }
}

/** Get a project's autonomy mode. */
function getProjectMode(projectId) {
  try {
    const row = getDb().prepare('SELECT dex_autonomy_mode FROM projects WHERE id = ?').get(projectId)
    return row?.dex_autonomy_mode || 'manual'
  } catch { return 'manual' }
}

/** Check if the project has a paused pipeline. */
function isPipelinePaused(projectId) {
  try {
    const row = getDb().prepare(
      "SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'paused' LIMIT 1"
    ).get(projectId)
    return !!row
  } catch { return false }
}

/** Get the project's current stage. */
function getCurrentStage(projectId) {
  try {
    const row = getDb().prepare('SELECT stage FROM projects WHERE id = ?').get(projectId)
    return row?.stage || null
  } catch { return null }
}

/** Check if all tasks in the project's current stage are done. */
function checkAllStageTasksDone(projectId) {
  try {
    const project = getDb().prepare('SELECT stage FROM projects WHERE id = ?').get(projectId)
    if (!project?.stage) return false
    const tasks = getDb().prepare(
      'SELECT status FROM tasks WHERE project_id = ? AND stage = ?'
    ).all(projectId, project.stage)
    if (tasks.length === 0) return false
    return tasks.every(t => t.status === 'done' || t.status === 'skipped')
  } catch { return false }
}

/** Count how many times a task has been retried (attempts > 1). */
function getRetryCount(taskId) {
  try {
    const row = getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE entity_id = ? AND tool_name = 'retry_task_with_prompt'"
    ).get(taskId)
    return row?.n || 0
  } catch { return 0 }
}

function emitHeartbeatNote(projectId, message) {
  // Write memory note
  try {
    import('./memoryService.js').then(m => {
      if (projectId) m.appendProjectNote({ project_id: projectId, body: `[heartbeat] ${message}` })
    }).catch(() => {})
  } catch { /* non-fatal */ }

  // Write system message to the relevant dex_session so it appears inline in chat
  try {
    import('./sessionService.js').then(svc => {
      const sessions = svc.listSessions(projectId ? { project_id: projectId } : {})
      const target = sessions.find(s => s.type === (projectId ? 'project' : 'global') && !s.archived)
      if (target) {
        svc.addMessage(target.id, { role: 'system', body: message })
      }
    }).catch(() => {})
  } catch { /* non-fatal */ }
}

// ─── Project health repair ────────────────────────────────────────────────

/**
 * Phase E §08 §2 — per-(project, stage) exponential backoff state.
 * Bug this fixes: Gloworm 2.0 fired scaffold_project 129× at grow stage
 * because grow legitimately has no tasks — the condition "no stage tasks +
 * brief exists" stayed true forever. We now exclude stages that don't need
 * scaffolding and back off retries for the rest.
 *
 * Kept in-memory (single-process assumption). Resets when stage changes.
 */
const scaffoldAttempts = new Map() // key: `${project_id}:${stage}` → { lastAt, attempts }

function getScaffoldKey(projectId, stage) { return `${projectId}:${stage}` }

function withinScaffoldBackoff(projectId, stage) {
  const state = scaffoldAttempts.get(getScaffoldKey(projectId, stage))
  if (!state) return false
  const baseMin = Number(settings.get('monitor_scaffold_backoff_base_min', 5)) || 5
  const maxHours = Number(settings.get('monitor_scaffold_max_backoff_hours', 24)) || 24
  const maxMs = maxHours * 60 * 60 * 1000
  const backoffMs = Math.min(Math.pow(2, state.attempts) * baseMin * 60 * 1000, maxMs)
  return Date.now() - state.lastAt < backoffMs
}

function recordScaffoldAttempt(projectId, stage) {
  const key = getScaffoldKey(projectId, stage)
  const prev = scaffoldAttempts.get(key) || { attempts: 0 }
  scaffoldAttempts.set(key, { lastAt: Date.now(), attempts: prev.attempts + 1 })
}

/** Drop any stale entries when a project advances stages (called from gate approve hook). */
export function clearScaffoldBackoff(projectId) {
  for (const key of scaffoldAttempts.keys()) {
    if (key.startsWith(`${projectId}:`)) scaffoldAttempts.delete(key)
  }
}

/**
 * Detect and repair broken project states for active (non-manual) projects.
 * Runs on the reconcile cycle (every 5 min).
 *
 * Detects: project at a stage with no tasks + has a brief → scaffold_project
 * creates the missing directory, brief doc, and spec task.
 */
async function repairBrokenProjects() {
  const db = getDb()
  const activeProjects = db.prepare(
    "SELECT id, name, stage, path FROM projects WHERE dex_autonomy_mode != 'manual' AND status = 'active'"
  ).all()

  // §08 §2.2 — post-launch stages legitimately have no tasks; never scaffold them.
  const excludedStages = parseJsonSetting('monitor_scaffold_excluded_stages', ['grow', 'maintain'])

  for (const proj of activeProjects) {
    if (excludedStages.includes(proj.stage)) continue

    if (withinScaffoldBackoff(proj.id, proj.stage)) continue

    // Check if project has tasks for its current stage
    const stageTasks = db.prepare(
      'SELECT id FROM tasks WHERE project_id = ? AND stage = ?'
    ).all(proj.id, proj.stage)

    if (stageTasks.length > 0) {
      // Tasks exist now — clear backoff state for this stage so a future
      // regression doesn't resume counting from an old attempt count.
      scaffoldAttempts.delete(getScaffoldKey(proj.id, proj.stage))
      continue
    }

    // No tasks for current stage — check if brief exists
    const brief = db.prepare(
      "SELECT id FROM briefs WHERE project_id = ? AND status = 'approved' LIMIT 1"
    ).get(proj.id)

    if (!brief) continue

    // Broken state: active project, no tasks, brief exists → scaffold
    const mode = getProjectMode(proj.id)
    recordScaffoldAttempt(proj.id, proj.stage)
    console.log(`[Heartbeat] Repairing project "${proj.name}" (${proj.stage}, no tasks, brief exists) — scaffolding`)
    emitHeartbeatNote(proj.id, `Auto-scaffolding: project at ${proj.stage} stage with no tasks — creating directory and spec task`)
    await invokeForProject(proj.id, mode, 'scaffold_project', { project_id: proj.id })
  }
}

function parseJsonSetting(key, fallback) {
  try {
    const v = settings.get(key, null)
    if (Array.isArray(v)) return v
    if (typeof v === 'string') return JSON.parse(v)
    return fallback
  } catch { return fallback }
}

/**
 * Phase E §08 §6 (Gloworm update) — look up the effective approval decision
 * for a task's stage, consulting the danger-zone allowlist so a CEO who
 * opted in to `approve_deliverable` can override a `manual` stage setting.
 * `force_manual` always blocks auto-approval.
 */
function resolveTaskStageApproval(projectId, taskId) {
  try {
    const db = getDb()
    const task = db.prepare('SELECT stage FROM tasks WHERE id = ?').get(taskId)
    const stage = task?.stage || null
    if (!stage) return { decision: 'auto', reason: 'no_task_stage' }
    // Spec 08 §6.2: stage setting is the sole gate. No allowlist override.
    return stageSettings.resolveStageApproval({ projectId, stage })
  } catch (err) {
    console.warn('[Heartbeat] resolveTaskStageApproval failed:', err.message)
    return { decision: 'auto', reason: 'resolver_error' }
  }
}

// ─── Count refresh ─────────────────────────────────────────────────────────

function refreshCounts() {
  const db = getDb()
  try {
    // Count both scheduled jobs (work_queue) and active pipeline tasks
    const scheduledRunning = db.prepare(
      `SELECT COUNT(*) as n FROM work_queue WHERE status = 'running'`
    ).get()?.n || 0
    const tasksRunning = db.prepare(
      `SELECT COUNT(*) as n FROM tasks WHERE status IN ('in_progress', 'validating', 'manual_in_progress')`
    ).get()?.n || 0
    state.running_jobs = scheduledRunning + tasksRunning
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
