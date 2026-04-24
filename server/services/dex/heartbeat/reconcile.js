// 5-minute reconcile tick. Two responsibilities:
//
//   1. reconcileSystemMonitors — ensures every non-manual project has the
//      standard task_failure / stalled_task / gate_ready monitors; cleans up
//      monitors for projects that reverted to manual mode.
//
//   2. repairBrokenProjects — detects active projects at a stage with no
//      tasks + an approved brief, and scaffolds them. Per-(project, stage)
//      exponential backoff keeps retries sane (Gloworm 2.0 retro).

import { getDb } from '../../../db/sqlite.js'
import * as settings from '../settingsService.js'
import * as monitorService from '../monitorService.js'
import * as notificationDispatcher from '../../notificationDispatcher.js'
import { logAudit } from '../../../utils/audit.js'
import { emitHeartbeatNote, invokeForProject, getProjectMode } from './eventHandlers.js'
import { isSleeping } from './state.js'
import {
  hasOrphanTasks,
  listOrphanTasks,
  proposeAndApproveReplan,
  proposeReplanOnly,
} from '../replanService.js'

function getStallThresholdMin() { return settings.get('heartbeat_stall_scan_min', 60) }

// ─── Scaffold backoff (per-project-stage) ──────────────────────────────────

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
  const s = scaffoldAttempts.get(getScaffoldKey(projectId, stage))
  if (!s) return false
  const baseMin = Number(settings.get('monitor_scaffold_backoff_base_min', 5)) || 5
  const maxHours = Number(settings.get('monitor_scaffold_max_backoff_hours', 24)) || 24
  const maxMs = maxHours * 60 * 60 * 1000
  const backoffMs = Math.min(Math.pow(2, s.attempts) * baseMin * 60 * 1000, maxMs)
  return Date.now() - s.lastAt < backoffMs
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

// ─── Project health repair ─────────────────────────────────────────────────

/**
 * Detect and repair broken project states for active (non-manual) projects.
 * Runs on the reconcile cycle (every 5 min).
 *
 * Detects: project at a stage with no tasks + has a brief → scaffold_project
 * creates the missing directory, brief doc, and spec task.
 */
export async function repairBrokenProjects() {
  const db = getDb()
  const activeProjects = db.prepare(
    "SELECT id, name, stage, path FROM projects WHERE dex_autonomy_mode != 'manual' AND status = 'active'",
  ).all()

  // §08 §2.2 — post-launch stages legitimately have no tasks; never scaffold them.
  const excludedStages = parseJsonSetting('monitor_scaffold_excluded_stages', ['grow', 'maintain'])

  for (const proj of activeProjects) {
    if (excludedStages.includes(proj.stage)) continue

    if (withinScaffoldBackoff(proj.id, proj.stage)) continue

    const stageTasks = db.prepare(
      'SELECT id FROM tasks WHERE project_id = ? AND stage = ?',
    ).all(proj.id, proj.stage)

    if (stageTasks.length > 0) {
      // Tasks exist now — clear backoff state for this stage so a future
      // regression doesn't resume counting from an old attempt count.
      scaffoldAttempts.delete(getScaffoldKey(proj.id, proj.stage))
      continue
    }

    // No tasks for current stage — check if brief exists
    const brief = db.prepare(
      "SELECT id FROM briefs WHERE project_id = ? AND status = 'approved' LIMIT 1",
    ).get(proj.id)

    if (!brief) continue

    const mode = getProjectMode(proj.id)
    recordScaffoldAttempt(proj.id, proj.stage)
    console.log(`[Heartbeat] Repairing project "${proj.name}" (${proj.stage}, no tasks, brief exists) — scaffolding`)
    emitHeartbeatNote(
      proj.id,
      `Auto-scaffolding: project at ${proj.stage} stage with no tasks — creating directory and spec task`,
      `${proj.id}:SCAFFOLD:${proj.stage}`,
    )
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

// ─── System monitor reconciliation ─────────────────────────────────────────

/**
 * Ensure every non-manual project has the standard set of system monitors.
 * Idempotent: checks for existing monitors by label prefix before creating.
 */
export function reconcileSystemMonitors() {
  const db = getDb()
  const projects = db.prepare(
    `SELECT id, name, dex_autonomy_mode FROM projects
      WHERE status = 'active' AND dex_autonomy_mode != 'manual'`,
  ).all()

  const existingMonitors = db.prepare(
    `SELECT project_id, kind, label FROM dex_monitors
      WHERE status = 'active' AND label LIKE '[system]%'`,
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
    `SELECT id FROM projects WHERE dex_autonomy_mode = 'manual' AND status = 'active'`,
  ).all().map(p => p.id)

  for (const projId of manualProjects) {
    const stale = db.prepare(
      `SELECT id FROM dex_monitors
        WHERE project_id = ? AND status = 'active' AND label LIKE '[system]%'`,
    ).all(projId)
    for (const m of stale) {
      monitorService.cancel(m.id)
    }
  }

  if (created > 0) console.log(`[Heartbeat] Reconciled: created ${created} system monitors`)
}

// ─── Orphan task reconciliation (L10) ─────────────────────────────────────
//
// Safety net for tasks that didn't get a work_queue row at creation time.
// Runs every reconcile tick (5 min). Iterates ALL active projects —
// deliberate deviation from repairBrokenProjects / reconcileSystemMonitors
// which filter `!= 'manual'`. Manual mode still needs the detector to run
// so it can notify the CEO.
//
// Autonomy routing:
//   manual                  → heartbeat note + ORPHAN_TASKS_DETECTED
//                             notification; no plan invocation.
//   supervised              → actor-scoped cooldown check; if cooled,
//                             propose_plan (posts DraftPlan to chat) +
//                             notification. CEO drives approval.
//   autonomous | continuous → propose_plan + decide_plan(approve_execute).
//                             PLAN_MATERIALISED fires via audit-hook.
//                             Compensating action metadata (cancel_plan)
//                             attached by toolbelt — revert is danger-zone
//                             gated (queues CEO approval in autonomous).
//
// Per-project try/catch is net-new belt-and-braces (siblings lack it).
// Failures write ORPHAN_RECONCILE_FAILED audit rows so no project rots
// silently.
//
// The lastOrphanHash Map suppresses tick-over-tick re-shouting for
// unchanged orphan sets (emitHeartbeatNote's 10s TTL doesn't cover 5m
// ticks), with a resurface TTL (default 24h) so genuinely stuck orphans
// keep pinging periodically. Map is process-local — service restart
// re-shouts once per manual project with orphans. Accepted as rare +
// bounded; persisting would add state complexity to a safety net.
//
// Spec: /home/paul/.claude/plans/nested-jumping-feather.md §3.4.

const SUPERVISED_COOLDOWN_KEY = 'orphan_reconcile_supervised_cooldown_min'
const RESURFACE_TTL_KEY = 'orphan_reconcile_resurface_h'

/** @type {Map<string, { hash: string, lastEmitMs: number }>} */
const lastOrphanHash = new Map()

/** Test-only reset of the dedup Map so tests see predictable state. */
export function __resetOrphanReconcileDedupForTest() {
  lastOrphanHash.clear()
}

/**
 * Orphan detector + materialiser. See module header for full semantics.
 */
export async function reconcileOrphanTasks() {
  if (isSleeping()) return

  const db = getDb()
  const active = db.prepare(
    "SELECT id, name FROM projects WHERE status = 'active'",
  ).all()
  const cooldownMin = Number(settings.get(SUPERVISED_COOLDOWN_KEY, 60)) || 60
  const resurfaceH = Number(settings.get(RESURFACE_TTL_KEY, 24)) || 24
  const resurfaceMs = resurfaceH * 3600 * 1000

  for (const proj of active) {
    // Declared outside the try so the catch's audit metadata can include
    // the mode at the time of failure (undefined if we threw before
    // getProjectMode ran).
    let mode = null
    try {
      if (!hasOrphanTasks(proj.id)) continue

      mode = getProjectMode(proj.id)
      const orphans = listOrphanTasks(proj.id)
      const currentHash = orphans.map(o => o.id).sort().join(',')
      const prev = lastOrphanHash.get(proj.id)
      const hashChanged = !prev || prev.hash !== currentHash
      const resurfaceDue = prev && (Date.now() - prev.lastEmitMs) >= resurfaceMs
      const shouldEmit = hashChanged || resurfaceDue
      const dedupKey = `${proj.id}:ORPHAN_TASKS:${currentHash}`

      if (mode === 'manual') {
        if (!shouldEmit) continue
        emitHeartbeatNote(
          proj.id,
          `${orphans.length} orphan task(s) detected — awaiting CEO action`,
          dedupKey,
        )
        notificationDispatcher.process({
          event_type: 'ORPHAN_TASKS_DETECTED',
          project_id: proj.id,
          entity_type: 'project',
          entity_id: proj.id,
          title: `${orphans.length} orphan task(s) in "${proj.name}"`,
          body: `Tasks created outside a plan. Review and approve materialisation.\n\n${orphans.map(o => `• ${o.title} (${o.stage}, ${o.status})`).join('\n')}`,
        })
        lastOrphanHash.set(proj.id, { hash: currentHash, lastEmitMs: Date.now() })
        continue
      }

      if (mode === 'supervised') {
        // Actor-scoped cooldown — only L10's own PLAN_PROPOSED rows count.
        // Keeps CEO-driven / QA-routing / future proposal-approval flows
        // from accidentally suppressing the detector.
        //
        // Comparison happens in SQL (datetime('now','-Nm')) rather than JS
        // to avoid the `new Date("YYYY-MM-DD HH:MM:SS")` local-vs-UTC parse
        // trap — SQLite writes UTC, but JS parses that ISO-ish string as
        // local time, so math across the two spaces is wrong by the TZ
        // offset.
        const cooldownRow = db.prepare(
          `SELECT 1 AS hit FROM audit_log
            WHERE event_type = 'PLAN_PROPOSED'
              AND entity_type = 'dex_plan'
              AND project_id = ?
              AND actor = 'dex-reconcile'
              AND created_at > datetime('now', ?)
            LIMIT 1`,
        ).get(proj.id, `-${cooldownMin} minutes`)
        const withinCooldown = !!cooldownRow

        if (withinCooldown) {
          if (shouldEmit) {
            emitHeartbeatNote(
              proj.id,
              `${orphans.length} orphan task(s) — proposal pending (cooldown)`,
              dedupKey,
            )
            lastOrphanHash.set(proj.id, { hash: currentHash, lastEmitMs: Date.now() })
          }
          continue
        }

        const result = await proposeReplanOnly(proj.id, { actor: 'dex-reconcile', mode })
        if (!result.ok) {
          console.warn(`[Heartbeat] orphan reconcile propose failed for ${proj.id}: ${result.reason}`)
          continue
        }
        emitHeartbeatNote(
          proj.id,
          `Plan proposed for ${orphans.length} orphan task(s) — awaiting CEO approval`,
          dedupKey,
        )
        notificationDispatcher.process({
          event_type: 'ORPHAN_TASKS_DETECTED',
          project_id: proj.id,
          entity_type: 'dex_plan',
          entity_id: result.plan_id,
          title: `Plan ready to approve in "${proj.name}"`,
          body: `Dex proposed a completion plan for ${orphans.length} orphan task(s). Review and approve in the project chat.`,
        })
        lastOrphanHash.set(proj.id, { hash: currentHash, lastEmitMs: Date.now() })
        continue
      }

      // autonomous | continuous
      if (!shouldEmit) continue
      const result = await proposeAndApproveReplan(proj.id, { actor: 'dex-reconcile', mode })
      if (!result.ok) {
        console.warn(`[Heartbeat] orphan reconcile replan failed for ${proj.id}: ${result.reason}`)
        continue
      }
      emitHeartbeatNote(
        proj.id,
        `Auto-materialised ${result.rows} orphan task(s) — revert = cancel_plan (queued approval in autonomous)`,
        dedupKey,
      )
      lastOrphanHash.set(proj.id, { hash: currentHash, lastEmitMs: Date.now() })
      // PLAN_MATERIALISED notification fires via audit→dispatcher hook
      // (planMaterialiser.js:46-56, notificationDispatcher.js:56).
      // Compensating action (cancel_plan) attached by toolbelt.js:150-162;
      // cancel_plan is danger_zone in autonomous (toolRegistry/plan.js:364-365)
      // so invoking it queues approval rather than silent flip.
    } catch (err) {
      console.error(`[Heartbeat] reconcileOrphanTasks error for ${proj.id}: ${err.message}`)
      try {
        logAudit(
          db,
          'ORPHAN_RECONCILE_FAILED',
          'project',
          proj.id,
          proj.id,
          `Orphan reconcile threw for project "${proj.name}": ${err.message}`,
          {
            error_message: err.message,
            error_stack: err.stack?.slice(0, 500) ?? null,
            mode,
          },
          'dex-reconcile',
        )
      } catch (auditErr) {
        console.error(`[Heartbeat] ORPHAN_RECONCILE_FAILED audit write also threw: ${auditErr.message}`)
      }
    }
  }
}
