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
import * as gateService from '../gateService.js'
import * as workflowPresets from './workflowPresets.js'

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

  // #020 — pull autonomy from the Smoke workflow preset so dex_settings is
  // the single source of truth. Fallback to 'supervised' only if the preset
  // row is missing (fresh install before migration 095 ran, or wiped).
  const smokePreset = workflowPresets.getPreset('smoke')
  const autonomy = smokePreset?.autonomy || 'supervised'
  projectRepo.updateField(project.id, 'dex_autonomy_mode', autonomy)

  // Phase 3a — apply e2e_smoke_reports_mode so the smoke run exercises the
  // new reports_mode resolver. Default seeded to 'every_stage' in migration
  // 096 so stage reports fire on every gate advance. Empty/unknown value
  // falls through to the projects.reports_mode default (NULL → final_only).
  const reportsMode = settingsService.get('e2e_smoke_reports_mode', '')
  if (reportsMode === 'final_only' || reportsMode === 'every_stage' || reportsMode === 'off') {
    projectRepo.updateField(project.id, 'reports_mode', reportsMode)
  }

  // Pin engine + model on every task in the smoke project. See
  // applySmokePins for why task-level override is the right layer (bypasses
  // the plan → scheduler engine-drift bug).
  applySmokePins(project.id)

  return { projectId: project.id, briefId, ideaId: idea.id, projectName }
}

/**
 * Apply `e2e_smoke_engine` + `e2e_smoke_model` settings as task pins on every
 * task in the smoke project. Idempotent: only pins tasks whose
 * engine_override is NULL, so a task the CEO has manually customised is
 * preserved, and re-invocation during the main loop only picks up newly
 * created tasks (spec → TASK_PLAN_PARSED creates design/build/test/launch
 * rows mid-flight).
 *
 * Task-level pins are chosen deliberately over project/stage-level or
 * plan-time decisions: `taskRunnerService` calls `resolveEngine` with
 * `task.engine_override` at priority #1 (stageSettings/engine.js task override branch),
 * which means the dispatch honours the pin regardless of what the tier
 * resolver, scheduler, or plan materialiser decided. This bypasses the
 * open engine-drift bug where plan-time decisions get dropped at dispatch.
 *
 * No-op when either setting is empty — lets CEO clear the pin by blanking
 * the field in Dex HQ → Settings → Heartbeat → Diagnostics.
 */
export function applySmokePins(projectId) {
  if (!projectId) return { pinned: 0 }
  const engine = settingsService.get('e2e_smoke_engine', '')
  const model = settingsService.get('e2e_smoke_model', '')
  if (!engine || !model) return { pinned: 0, reason: 'settings_empty' }

  const result = getDb().prepare(
    `UPDATE tasks
        SET engine_override = ?,
            model_override = ?
      WHERE project_id = ?
        AND engine_override IS NULL`,
  ).run(engine, model, projectId)

  return { pinned: result.changes, engine, model }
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

  // Track which stages the harness has tried to drive an advance OUT of
  // (so it doesn't re-fire `directAdvance` for the same fromStage). Written
  // by the harness-wins branch only — see Phase 3a smoke-race fix.
  const gatesAdvanced = new Set()

  // Track which stages we've already fired `replanRemaining` FROM. Separate
  // from `gatesAdvanced` because an advance can be driven by the orchestrator
  // (e.g. via authority_rules(approve_gate)=auto) without the harness ever
  // calling directAdvance, and vice versa. Mixing the two key spaces regresses
  // the harness-wins path — keep them independent.
  const replanFiredFor = new Set()

  // Last stage the poll loop observed. Used to detect advances driven by
  // any actor (orchestrator or harness). Initialised lazily on the first
  // poll inside `maybeReplanAfterAdvance`.
  let lastObservedStage = null

  // Main loop: drain pending deliverables (event-driven), then check whether
  // the current stage is done and proactively advance the gate. Audit events
  // for GATE_ADVANCE_REQUESTED don't fire automatically — that's only set
  // when someone explicitly calls requestAdvancement — so the harness polls
  // project/tasks state to know when to advance.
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

    // Step 0 — pin newly-created tasks to the smoke engine/model. Mid-flight
    // task creation (TASK_PLAN_PARSED after spec, replanRemaining after each
    // gate) produces rows with engine_override=NULL; the pin catches them
    // before the scheduler dispatches. Idempotent on already-pinned rows.
    applySmokePins(projectId)

    // Step 1 — drain deliverable-review events. Approving a deliverable
    // marks the task done and (via orchestratorService) parses the
    // TASK_PLAN for spec deliverables to materialise subsequent-stage
    // tasks.
    const events = recentEvents(projectId, runStart)
    for (const evt of events) {
      if (handled.has(evt.id)) continue

      if (evt.event_type === 'DELIVERABLE_CREATED' && phase === 'executing') {
        const delivId = evt.entity_id
        if (delivId) {
          await invokeSafe(
            'review_deliverable',
            { id: delivId, decision: 'approved', notes: 'E2E smoke auto-approve' },
            projectId,
          )
          handled.add(evt.id)
          lastProgressAt = Date.now()
        }
        continue
      }

      if (evt.event_type === 'COMPLETION_REVIEW_OFFERED' && phase === 'executing') {
        phase = 'review_offered'
        handled.add(evt.id)
        lastProgressAt = Date.now()
        const res = await invokeSafe('review_project', { project_id: projectId }, projectId)
        if (res?.ok && res.output?.summary) {
          return finalise({
            runId, projectId, runStart, outcome: 'ok',
            extra: { review_summary: res.output.summary },
          })
        } else if (res && !res.ok) {
          return abort('review_project_failed', { error: res.error })
        }
        continue
      }

      if (evt.event_type === 'PROJECT_COMPLETED' && phase === 'executing') {
        handled.add(evt.id)
        lastProgressAt = Date.now()
        continue
      }
    }

    // Step 2 — if we're still executing, check whether the current stage
    // has all its tasks done. If yes and we haven't advanced this gate,
    // call gateService.directAdvance() — this does validation + branch
    // merge + stage advance + GATE_APPROVED audit in one shot.
    //
    // We call the service directly, NOT through the toolbelt, because:
    // - `approve_gate` requires a pending gate request (fired by
    //   requestAdvancement) to resolve; nothing auto-fires that.
    // - A two-step request_advancement → approve_gate would work but
    //   means dealing with danger-zone-queue approval in supervised mode.
    // - `directAdvance` skips both layers — it's the "I AM the CEO,
    //   advance now" primitive. Exactly what the harness is.
    if (phase === 'executing') {
      // 1. Detect an advance that ANY actor drove (orchestrator auto-advance
      //    or the harness's own directAdvance below) and fire replan +
      //    pin-application exactly once per fromStage. The helper reads
      //    projects.stage fresh, initialises lastObservedStage on the first
      //    poll, and is keyed on its own replanFiredFor Set.
      const advance = await maybeReplanAfterAdvance({
        projectId,
        lastObservedStage,
        replanFiredFor,
        applyPinsFn: applySmokePins,
        replanFn: replanRemaining,
      })
      if (advance.advanced) {
        lastObservedStage = advance.currentStage
        lastProgressAt = Date.now()
      } else if (advance.currentStage && lastObservedStage === null) {
        // First-poll initialiser — helper returned {advanced:false}, but we
        // still need to record the current stage so the next poll can detect
        // a delta.
        lastObservedStage = advance.currentStage
      }

      // 2. If no actor has advanced out of the current stage yet AND the
      //    harness detects all tasks are done, drive the advance ourselves.
      //    Only fires when the orchestrator's auto-approve chain can't (e.g.,
      //    stage has approval_mode='manual' or authority_rules deny auto).
      const currentStage = advance.currentStage
      if (currentStage && currentStage !== 'maintain' && !gatesAdvanced.has(currentStage)) {
        if (allStageTasksDone(projectId, currentStage)) {
          try {
            const result = await gateService.directAdvance(projectId, 'E2E smoke auto-advance')
            if (result?.ok) {
              gatesAdvanced.add(currentStage)
              lastProgressAt = Date.now()
              // Replan + pin-application fires on the NEXT poll via the
              // delta block above — no inline call needed here.
            } else if (result?.raced) {
              // The orchestrator won the Fix C race guard. Benign — the
              // delta block will pick up the stage change on the next poll.
              gatesAdvanced.add(currentStage)
            } else {
              console.warn(`[e2e-smoke] directAdvance not ok:`, result?.reason)
              // Don't add to gatesAdvanced — next loop retries.
            }
          } catch (err) {
            console.warn(`[e2e-smoke] directAdvance threw:`, err.message)
          }
        }
      }
    }

    await sleep(pollSec * 1000)
  }
}

/**
 * Propose + approve a completion plan for the project's UNPLANNED queued
 * tasks. Skipped when every queued task is already referenced by a
 * work_queue row — otherwise subsequent gate advances would create
 * duplicate work_queue entries for the same task (one per plan_id),
 * and the scheduler dispatches each duplicate separately: you'd see the
 * same build task run twice, once fails, calendar shows a ghost.
 *
 * Real-world sequence where this matters:
 *   spec completes → TASK_PLAN_PARSED creates 6 new task rows →
 *   gate advance → replanRemaining MUST plan (none in work_queue yet) →
 *   plan includes design+build+test+launch tasks →
 *   design tasks complete → gate advance → replanRemaining MUST SKIP
 *   (build/test/launch are already materialised in work_queue from
 *   the previous plan).
 */
async function replanRemaining(projectId) {
  try {
    if (!hasUnplannedTasks(projectId)) return // idempotent — nothing new to plan

    const proposal = await toolbelt.invoke('propose_plan', {
      kind: 'completion',
      project_id: projectId,
      intent: { intent: 'complete_project', params: { project_id: projectId } },
    }, { actor: 'e2e-smoke', mode: 'autonomous', projectId })

    if (!proposal?.ok) {
      console.warn(`[e2e-smoke] replan propose_plan not ok:`, proposal?.error)
      return
    }
    const planId = proposal.output?.id
    const taskCount = proposal.output?.tasks?.length ?? 0
    if (!planId || taskCount === 0) {
      // Nothing left to plan — project is either already done or the next
      // stage has no queued tasks. Either way, no harm.
      return
    }

    const approval = await toolbelt.invoke('decide_plan', {
      plan_id: planId, action: 'approve_execute',
    }, { actor: 'e2e-smoke', mode: 'autonomous', projectId })

    if (!approval?.ok) {
      console.warn(`[e2e-smoke] replan decide_plan not ok:`, approval?.error)
    }
  } catch (err) {
    console.warn(`[e2e-smoke] replan threw:`, err.message)
  }
}

/**
 * Fires replan + pin-application exactly once per (fromStage → toStage)
 * gate transition, regardless of who drove the advance (orchestrator
 * auto-advance or the harness's own directAdvance). Keyed on its own
 * `replanFiredFor` Set so the harness-drives-advance branch's
 * `gatesAdvanced` writes don't accidentally suppress us — see plan
 * `/home/paul/.claude/plans/purrfect-finding-hinton.md` § "Key-space
 * correction — two distinct sets" for why the two dedup sets must
 * stay decoupled.
 *
 * `applyPinsFn` + `replanFn` are injected so tests can stub them.
 *
 * @param {object} params
 * @param {string} params.projectId
 * @param {string|null} params.lastObservedStage - the stage the caller
 *   last saw on a prior poll. null = first poll; helper initialises by
 *   returning advanced:false and the current stage.
 * @param {Set<string>} params.replanFiredFor - stages we've already
 *   fired replan FROM. Mutated on a successful advance.
 * @param {(projectId: string) => void} params.applyPinsFn
 * @param {(projectId: string) => Promise<void>} params.replanFn
 * @returns {Promise<{advanced: boolean, currentStage: string|null, fromStage?: string}>}
 */
export async function maybeReplanAfterAdvance({ projectId, lastObservedStage, replanFiredFor, applyPinsFn, replanFn }) {
  const project = getDb().prepare('SELECT stage FROM projects WHERE id = ?').get(projectId)
  const currentStage = project?.stage
  if (!currentStage) return { advanced: false, currentStage: null }
  if (lastObservedStage === null) return { advanced: false, currentStage }
  if (currentStage === lastObservedStage) return { advanced: false, currentStage }
  if (replanFiredFor.has(lastObservedStage)) return { advanced: false, currentStage }

  replanFiredFor.add(lastObservedStage)
  applyPinsFn(projectId)
  await replanFn(projectId)
  return { advanced: true, currentStage, fromStage: lastObservedStage }
}

/**
 * True when the project has at least one queued task that has NO
 * corresponding work_queue row. Answer "yes" means replanRemaining
 * should fire — there are tasks the scheduler can't see yet.
 */
function hasUnplannedTasks(projectId) {
  const row = getDb().prepare(
    `SELECT COUNT(*) AS n FROM tasks t
      WHERE t.project_id = ?
        AND t.status IN ('queued', 'blocked')
        AND NOT EXISTS (
          SELECT 1 FROM work_queue wq
           WHERE wq.task_id = t.id
             AND wq.status NOT IN ('cancelled', 'failed')
        )`,
  ).get(projectId)
  return (row?.n || 0) > 0
}

/** True when every task at the given stage for the project is done/skipped. */
function allStageTasksDone(projectId, stage) {
  const tasks = getDb().prepare(
    `SELECT status FROM tasks WHERE project_id = ? AND stage = ?`,
  ).all(projectId, stage)
  if (tasks.length === 0) return false
  return tasks.every(t => t.status === 'done' || t.status === 'skipped')
}

/**
 * Safe toolbelt invoke — returns result or null on throw. Extra ctx
 * fields (e.g. _bypass_gates) can be passed in; they merge over the
 * default harness ctx.
 */
async function invokeSafe(tool, input, projectId, extraCtx = {}) {
  try {
    const result = await toolbelt.invoke(tool, input, {
      actor: 'e2e-smoke', mode: 'autonomous', projectId, ...extraCtx,
    })
    if (!result?.ok) {
      console.warn(`[e2e-smoke] ${tool} returned not-ok:`, result?.reason, result?.error)
    }
    return result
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

export function writeReport({ runId, projectId, runStart, outcome, totalCost, extra }) {
  try {
    // Resolve the smoke project's own directory so the report lives next to
    // the project it describes, not in whichever cwd PS happened to boot from.
    const project = getDb().prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
    if (!project?.path) return null
    const projectRoot = projectService.resolveProjectPath(project.path)
    if (!projectRoot) return null
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const reportsDir = join(projectRoot, 'docs', 'smoke-reports')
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

export const __test__ = { activeRuns, driveStateMachine, seedSmokeProject, sumProjectCost, recentEvents, applySmokePins, maybeReplanAfterAdvance }
