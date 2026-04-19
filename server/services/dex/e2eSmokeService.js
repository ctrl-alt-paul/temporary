/**
 * @module dex/e2eSmokeService
 * End-to-end smoke harness — slice 6.5 Flavour B.
 *
 * Drives a full project lifecycle against real LLMs using tool-direct API
 * invocations (NOT chat-mimic SSE): seeds idea+brief+project via the canonical
 * createProjectFromBrief path, then runs an event-driven state machine that
 * propose_plan / decide_plan / review_deliverable / advance_gate /
 * review_project through the toolbelt until the project reaches maintain +
 * the review step completes. Cost + time caps abort the run cleanly.
 *
 * Public entry: runSmokeTest({opts}) — fire-and-forget; returns quickly with
 * { runId, projectId, state:'running' }. Results land via the report writer
 * + audit log + chat summary.
 *
 * Spec: docs/dex/phase-e/slice-06.5-e2e-harness.md
 */
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import * as settingsService from './settingsService.js'
import * as sessionService from './sessionService.js'
import * as projectService from '../projectService.js'
import * as projectRepo from '../../repos/projectRepo.js'
import * as ideasService from '../ideasService.js'
import * as toolbelt from './toolbelt.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURES_DIR = join(__dirname, '..', '..', '..', 'tests', 'fixtures')

/** Track active runs so a second `run_e2e_smoke` can refuse while one is running. */
const activeRuns = new Set()

/**
 * Run an end-to-end smoke test. Fire-and-forget — returns a handle
 * immediately; the actual run completes asynchronously.
 *
 * @returns {{ ok: boolean, runId: string, projectId?: string, expected_duration_min?: number, error?: string }}
 */
export function runSmokeTest() {
  if (activeRuns.size > 0) {
    return { ok: false, error: 'another E2E smoke run is already in progress' }
  }
  const runId = randomUUID()
  activeRuns.add(runId)

  let projectId = null
  try {
    const seeded = seedSmokeProject()
    projectId = seeded.projectId

    logAudit(
      getDb(), 'E2E_SMOKE_STARTED', 'project', projectId, projectId,
      `E2E smoke run ${runId} started for project ${seeded.projectName}`,
      { run_id: runId, project_id: projectId, brief_id: seeded.briefId },
      'dex',
    )

    // Fire-and-forget run. Errors are caught inside; run exits the pool
    // via cleanup in its own finally.
    driveStateMachine({ runId, projectId, runStart: Date.now() })
      .catch(err => console.error(`[e2e-smoke] run ${runId} crashed:`, err))

    return {
      ok: true,
      runId,
      projectId,
      expected_duration_min: Number(settingsService.get('e2e_smoke_max_wait_min', 90)),
    }
  } catch (err) {
    activeRuns.delete(runId)
    if (projectId) {
      logAudit(
        getDb(), 'E2E_SMOKE_FAILED', 'project', projectId, projectId,
        `E2E smoke run ${runId} failed to start: ${err.message}`,
        { run_id: runId, reason: 'seed_failed', error: err.message },
        'dex',
      )
    }
    return { ok: false, runId, error: err.message }
  }
}

// ─── Seed ─────────────────────────────────────────────────────────────────

/** Seed idea + approved brief + project via the canonical flow. */
export function seedSmokeProject() {
  const briefPath = join(FIXTURES_DIR, 'e2e-brief-weather-widget.json')
  const briefContent = JSON.parse(readFileSync(briefPath, 'utf8'))

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16)
  const projectName = `E2E Smoke — Weather Widget (${timestamp})`

  // Clone the brief content so project name includes the timestamp (keeps
  // slugs unique across multiple smoke runs).
  const runBriefContent = { ...briefContent, name: projectName }

  const idea = ideasService.createIdea(projectName)

  const briefId = randomUUID()
  const db = getDb()
  db.prepare(
    `INSERT INTO briefs (id, project_id, idea_id, content_json, status, version, created_at, approved_at, approved_by)
     VALUES (?, NULL, ?, ?, 'approved', 1, datetime('now'), datetime('now'), 'e2e-smoke')`,
  ).run(briefId, idea.id, JSON.stringify(runBriefContent))

  const project = projectService.createProjectFromBrief(briefId)

  // Switch autonomy to supervised so the approval chain runs. Default is
  // 'manual' (per the projects-table default); the harness needs events
  // to fire for deliverable review + gate advance.
  projectRepo.updateField(project.id, 'dex_autonomy_mode', 'supervised')

  return { projectId: project.id, briefId, ideaId: idea.id, projectName }
}

// ─── State machine ────────────────────────────────────────────────────────

/**
 * Drive the project from spec → maintain + review. The state machine is
 * a loop that polls audit_log + dex_messages for expected events and
 * invokes the right tool in response.
 *
 * Termination:
 *   - Happy path: review_project summary posted → done.
 *   - Cost cap exceeded → abort.
 *   - Total time cap exceeded → abort.
 *   - Per-event timeout (expected event not fired in N minutes) → abort.
 */
async function driveStateMachine({ runId, projectId, runStart }) {
  const pollSec = Number(settingsService.get('e2e_smoke_event_poll_sec', 3)) || 3
  const maxCostUsd = Number(settingsService.get('e2e_smoke_max_cost_usd', 10)) || 10
  const maxWaitMin = Number(settingsService.get('e2e_smoke_max_wait_min', 90)) || 90
  const perEventTimeoutMin = Number(settingsService.get('e2e_smoke_per_event_timeout_min', 10)) || 10

  /** Events already reacted to (id-based dedupe). */
  const handled = new Set()

  /** Phases advance monotonically to avoid tripping on stale events. */
  let phase = 'start' // start → planning → executing → review_offered → reviewing → done
  let completionPlanId = null
  let reviewPlanId = null
  let lastProgressAt = Date.now()

  const abort = (reason, extra = {}) => {
    finalise({ runId, projectId, runStart, outcome: reason, extra })
  }

  // Kick off: propose the completion plan directly.
  try {
    const res = await toolbelt.invoke('propose_plan', {
      kind: 'completion',
      project_id: projectId,
      intent: { intent: 'complete_project', params: { project_id: projectId } },
    }, { actor: 'e2e-smoke', mode: 'autonomous', projectId })
    if (!res.ok) {
      return abort('propose_plan_failed', { error: res.error })
    }
    completionPlanId = res.output?.id ?? null
    if (!completionPlanId) return abort('propose_plan_no_id')
    phase = 'planning'
  } catch (err) {
    return abort('propose_plan_threw', { error: err.message })
  }

  // Approve the plan (decide_plan approve_execute).
  try {
    const res = await toolbelt.invoke('decide_plan', {
      plan_id: completionPlanId, action: 'approve_execute',
    }, { actor: 'e2e-smoke', mode: 'autonomous', projectId })
    if (!res.ok) return abort('decide_plan_failed', { error: res.error })
    phase = 'executing'
    lastProgressAt = Date.now()
  } catch (err) {
    return abort('decide_plan_threw', { error: err.message })
  }

  // Main event loop.
  while (true) {
    const runtimeMin = (Date.now() - runStart) / 60_000
    if (runtimeMin > maxWaitMin) {
      return abort('time_cap_exceeded', { runtime_min: runtimeMin.toFixed(1) })
    }

    const totalCost = sumProjectCost(projectId, runStart)
    if (totalCost > maxCostUsd) {
      return abort('cost_cap_exceeded', { total_cost_usd: totalCost.toFixed(4) })
    }

    const sinceProgressMin = (Date.now() - lastProgressAt) / 60_000
    if (sinceProgressMin > perEventTimeoutMin) {
      return abort('per_event_timeout', {
        since_progress_min: sinceProgressMin.toFixed(1),
        current_phase: phase,
      })
    }

    // Scan audit_log for newly-fired events we care about.
    const events = recentEvents(projectId, runStart)

    for (const evt of events) {
      if (handled.has(evt.id)) continue

      // Deliverable review (supervised mode queues approval; we approve).
      if (evt.event_type === 'DELIVERABLE_CREATED' && phase === 'executing') {
        const delivId = evt.entity_id
        if (delivId) {
          await invokeSafe('review_deliverable', { id: delivId, decision: 'approve', notes: 'E2E smoke auto-approve' }, projectId)
          handled.add(evt.id)
          lastProgressAt = Date.now()
        }
        continue
      }

      // Gate advance.
      if (evt.event_type === 'GATE_ADVANCE_REQUESTED' && phase === 'executing') {
        await invokeSafe('advance_gate', { project_id: projectId }, projectId)
        handled.add(evt.id)
        lastProgressAt = Date.now()
        continue
      }

      // Completion report posted + review offered.
      if (evt.event_type === 'COMPLETION_REVIEW_OFFERED' && phase === 'executing') {
        phase = 'review_offered'
        handled.add(evt.id)
        lastProgressAt = Date.now()

        // Invoke review_project directly (equivalent to CEO typing "yes").
        const res = await invokeSafe('review_project', { project_id: projectId }, projectId)
        if (res?.ok && res.output?.summary) {
          // review_project is synchronous — finish inline.
          phase = 'done'
          return finalise({
            runId, projectId, runStart,
            outcome: 'ok',
            extra: { review_summary: res.output.summary },
          })
        } else if (res && !res.ok) {
          return abort('review_project_failed', { error: res.error })
        }
        continue
      }

      // Safety: project completed but no review offer within window -> still done.
      if (evt.event_type === 'PROJECT_COMPLETED' && phase === 'executing') {
        handled.add(evt.id)
        lastProgressAt = Date.now()
        // Wait one more poll; review offer audit fires right after.
        continue
      }
    }

    await sleep(pollSec * 1000)
  }
}

/** Safe toolbelt invoke — returns result or null on throw. */
async function invokeSafe(tool, input, projectId) {
  try {
    return await toolbelt.invoke(tool, input, {
      actor: 'e2e-smoke', mode: 'autonomous', projectId,
    })
  } catch (err) {
    console.warn(`[e2e-smoke] ${tool} threw:`, err.message)
    return null
  }
}

/**
 * Most recent audit events for the project since the run started.
 *
 * IMPORTANT: audit_log.created_at is stored by SQLite's datetime('now') as
 * `YYYY-MM-DD HH:MM:SS` (space separator). JS ISO strings use `T` and end
 * in `Z` — lexicographic comparison of `'2026-04-19 13:32:54' >= '2026-04-19T13:30:01.000Z'`
 * returns FALSE (space 0x20 < T 0x54), so a raw ISO parameter silently
 * excludes every row. Wrapping the parameter with SQLite's `datetime()`
 * forces it to parse and compare as an actual time value.
 *
 * This bug ate 10 minutes of my first smoke run. The same pattern lives
 * in heartbeatService.pollNewEvents (fixed in the same commit).
 */
function recentEvents(projectId, runStartMs) {
  const sinceIso = new Date(runStartMs).toISOString()
  return getDb().prepare(
    `SELECT id, event_type, entity_id, metadata_json, created_at
       FROM audit_log
      WHERE project_id = ? AND created_at >= datetime(?)
      ORDER BY created_at ASC`,
  ).all(projectId, sinceIso)
}

/** Sum cost_usd across all task_run_attempts for this project since run start. */
export function sumProjectCost(projectId, runStartMs) {
  const sinceIso = new Date(runStartMs).toISOString()
  const row = getDb().prepare(
    `SELECT COALESCE(SUM(tra.cost_usd), 0) AS total
       FROM task_run_attempts tra
       JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ?
        AND tra.started_at >= datetime(?)`,
  ).get(projectId, sinceIso)
  return Number(row?.total) || 0
}

// ─── Finalise (report + audit + summary) ──────────────────────────────────

function finalise({ runId, projectId, runStart, outcome, extra = {} }) {
  const duration_min = ((Date.now() - runStart) / 60_000).toFixed(1)
  const totalCost = sumProjectCost(projectId, runStart)
  const reportPath = writeReport({ runId, projectId, runStart, outcome, totalCost, extra })

  // Full summary into the project's Dex HQ session — keeps the whole
  // story (plan proposal, completion report, review, smoke summary)
  // in one place for CEO to scroll through post-mortem.
  try {
    const projectSession = sessionService.ensureProjectSession(projectId)
    sessionService.addMessage(projectSession.id, {
      role: 'dex',
      body: [
        `**E2E smoke run complete — \`${outcome}\`**`,
        ``,
        `- Run id: \`${runId}\``,
        `- Duration: ${duration_min} min`,
        `- Total cost: $${totalCost.toFixed(4)}`,
        reportPath ? `- Report: \`${reportPath}\`` : null,
      ].filter(Boolean).join('\n'),
      meta_json: JSON.stringify({ kind: 'e2e_smoke_summary', run_id: runId, outcome }),
    })
  } catch (err) {
    console.warn('[e2e-smoke] project session summary post failed:', err.message)
  }

  // One-liner into the global session so CEO's home chat shows the
  // signal even without navigating into the smoke project.
  try {
    const globalSession = sessionService.ensureGlobalSession()
    const shortRun = runId.slice(0, 8)
    sessionService.addMessage(globalSession.id, {
      role: 'dex',
      body: `E2E smoke \`${shortRun}\` — **${outcome}** (${duration_min} min, $${totalCost.toFixed(4)}). See the smoke project's session for the full summary.`,
      meta_json: JSON.stringify({ kind: 'e2e_smoke_signal', run_id: runId, project_id: projectId, outcome }),
    })
  } catch { /* non-fatal */ }

  logAudit(
    getDb(),
    outcome === 'ok' ? 'E2E_SMOKE_COMPLETED' : 'E2E_SMOKE_FAILED',
    'project', projectId, projectId,
    `E2E smoke run ${runId} ${outcome}`,
    { run_id: runId, outcome, duration_min, total_cost_usd: totalCost, report_path: reportPath, ...extra },
    'dex',
  )

  activeRuns.delete(runId)
}

function writeReport({ runId, projectId, runStart, outcome, totalCost, extra }) {
  try {
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const reportsDir = join(process.cwd(), 'docs', 'smoke-reports')
    if (!existsSync(reportsDir)) mkdirSync(reportsDir, { recursive: true })
    const path = join(reportsDir, `e2e-smoke-${ts}.md`)

    const events = recentEvents(projectId, runStart)
    const db = getDb()
    const tasks = db.prepare(
      `SELECT id, title, stage, status FROM tasks WHERE project_id = ? ORDER BY sort_order`,
    ).all(projectId)
    const proposals = db.prepare(
      `SELECT id, title, type, source, status FROM proposals WHERE target_project_id = ? ORDER BY created_at`,
    ).all(projectId)

    const lines = [
      `# E2E Smoke Report — ${runId}`,
      ``,
      `_${new Date().toISOString()}_`,
      ``,
      `## Outcome: \`${outcome}\``,
      ``,
      `- Project id: \`${projectId}\``,
      `- Run start: ${new Date(runStart).toISOString()}`,
      `- Duration: ${((Date.now() - runStart) / 60_000).toFixed(1)} min`,
      `- Total cost: $${totalCost.toFixed(4)}`,
      extra && Object.keys(extra).length > 0
        ? `- Extra: \`${JSON.stringify(extra).slice(0, 200)}\``
        : null,
      ``,
      `## Tasks (${tasks.length})`,
      '',
      '| Stage | Title | Status |',
      '|---|---|---|',
      ...tasks.map(t => `| ${t.stage || '—'} | ${escapeCell(t.title)} | ${t.status} |`),
      ``,
      `## Proposals filed (${proposals.length})`,
      proposals.length === 0
        ? '_None._'
        : proposals.map(p => `- \`${p.type}\` / \`${p.source}\` — ${escapeCell(p.title)} (${p.status})`).join('\n'),
      ``,
      `## Event timeline (${events.length})`,
      '',
      ...events.map(e =>
        `- \`${e.created_at}\` — **${e.event_type}**${e.entity_id ? ` (${e.entity_id.slice(0, 8)}…)` : ''}`,
      ),
    ].filter(Boolean)

    writeFileSync(path, lines.join('\n'), 'utf8')
    return path
  } catch (err) {
    console.warn('[e2e-smoke] report write failed:', err.message)
    return null
  }
}

function escapeCell(s) { return String(s ?? '').replace(/\|/g, '\\|') }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

export const __test__ = { activeRuns, driveStateMachine, seedSmokeProject, sumProjectCost, recentEvents }
