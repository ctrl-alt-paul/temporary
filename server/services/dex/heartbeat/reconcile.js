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
import { emitHeartbeatNote, invokeForProject, getProjectMode } from './eventHandlers.js'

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
