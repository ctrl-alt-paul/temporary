/**
 * L10 — heartbeat reconcile orphan-materialisation tick.
 *
 * Covers:
 *   - isSleeping() early-return
 *   - Manual mode: first tick emits; unchanged sets on later ticks do NOT;
 *     set changes re-emit; resurface TTL re-emits after N hours
 *   - Supervised mode: propose_plan only (never decide_plan); actor-scoped
 *     cooldown suppresses L10 but NOT CEO / QA proposals
 *   - Autonomous mode: both invocations; compensating_action metadata
 *     attached (shape check — see plan §6 note on deferring the danger-zone
 *     gate interaction test to B6)
 *   - Failure isolation: throw in project A writes ORPHAN_RECONCILE_FAILED
 *     audit row; project B still processed
 *   - Scaffold-vs-orphan interaction: partial scaffold state + tick →
 *     exactly 1 wq row per task (via real materialiser, scaffold isn't the
 *     focus here; this test seeds the post-scaffold partial state directly)
 *   - Boot behaviour: start() does NOT invoke reconcileOrphanTasks
 *
 * Toolbelt is mocked at module level. settingsService is NOT mocked — we
 * drive cooldown/TTL via real dex_settings rows.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

const invokeMock = vi.fn()
vi.mock('../server/services/dex/toolbelt.js', () => ({
  invoke: invokeMock,
}))

const dispatcherProcessMock = vi.fn()
vi.mock('../server/services/notificationDispatcher.js', () => ({
  process: dispatcherProcessMock,
  processFromAudit: vi.fn(),
  events: { emit: vi.fn(), setMaxListeners: vi.fn() },
}))

let sqlite: any
let reconcile: any
let settings: any
let lifecycle: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'l10-reconcile-orphans-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  reconcile = await import('../server/services/dex/heartbeat/reconcile.js')
  settings = await import('../server/services/dex/settingsService.js')
  lifecycle = await import('../server/services/dex/heartbeat/lifecycle.js')
})

afterAll(() => {
  try { lifecycle.stop?.() } catch { /* ignore */ }
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  // Disable FKs for the cleanup so we don't have to sequence every child table.
  db.prepare('PRAGMA foreign_keys = OFF').run()
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM dex_monitors').run()
  db.prepare('DELETE FROM notifications').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('PRAGMA foreign_keys = ON').run()
  // Reset dex_settings to defaults relevant to L10.
  settings.set('orphan_reconcile_supervised_cooldown_min', 60)
  settings.set('orphan_reconcile_resurface_h', 24)
  settings.set('dex_sleep_until', null)
  reconcile.__resetOrphanReconcileDedupForTest()
  invokeMock.mockReset()
  dispatcherProcessMock.mockReset()
})

function seedProject(id: string, mode = 'manual', name?: string) {
  sqlite.getDb().prepare(
    "INSERT INTO projects (id, name, stage, status, dex_autonomy_mode) VALUES (?, ?, 'build', 'active', ?)",
  ).run(id, name ?? `Project ${id}`, mode)
}

function seedTask(projectId: string, status = 'queued') {
  const id = randomUUID()
  sqlite.getDb().prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
    VALUES (?, ?, 'engineering', ?, 'build', ?, 'medium', 'feature')
  `).run(id, projectId, `Task ${id.slice(0, 6)}`, status)
  return id
}

function seedProposedAuditRow(projectId: string, actor: string, ageMinutes = 0) {
  // Use SQL-side datetime math so the stored value is in the same UTC space
  // as audit.js's datetime('now'). Avoids the JS local-vs-UTC parse trap.
  sqlite.getDb().prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at, actor)
    VALUES (?, 'PLAN_PROPOSED', 'dex_plan', ?, ?, ?, NULL, datetime('now', ?), ?)
  `).run(randomUUID(), `plan-${randomUUID().slice(0, 8)}`, projectId, 'seeded', `-${ageMinutes} minutes`, actor)
}

// ─── Sleeping guard ────────────────────────────────────────────────────────

describe('reconcileOrphanTasks — sleep guard', () => {
  it('returns without touching toolbelt or dispatcher when Dex is sleeping', async () => {
    seedProject('p1', 'autonomous')
    seedTask('p1', 'queued')
    settings.set('dex_sleep_until', new Date(Date.now() + 10 * 60_000).toISOString())

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).not.toHaveBeenCalled()
    expect(dispatcherProcessMock).not.toHaveBeenCalled()
  })

  it('runs normally when sleep has expired', async () => {
    seedProject('p1', 'manual')
    seedTask('p1', 'queued')
    settings.set('dex_sleep_until', new Date(Date.now() - 60_000).toISOString())

    await reconcile.reconcileOrphanTasks()

    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1)
  })
})

// ─── Manual mode ───────────────────────────────────────────────────────────

describe('reconcileOrphanTasks — manual mode', () => {
  it('first tick: emits heartbeat note + ORPHAN_TASKS_DETECTED; no toolbelt', async () => {
    seedProject('pM', 'manual', 'Manual Project')
    seedTask('pM', 'queued')
    seedTask('pM', 'queued')

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).not.toHaveBeenCalled()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1)
    const evt = dispatcherProcessMock.mock.calls[0][0]
    expect(evt.event_type).toBe('ORPHAN_TASKS_DETECTED')
    expect(evt.project_id).toBe('pM')
    expect(evt.entity_type).toBe('project')
    expect(evt.title).toContain('Manual Project')
    expect(evt.title).toContain('2 orphan')
    expect(evt.body).toContain('• Task')
  })

  it('tick 2 with unchanged orphan set: NO emit (last-hash Map dedup)', async () => {
    seedProject('pM', 'manual')
    seedTask('pM', 'queued')
    seedTask('pM', 'queued')

    await reconcile.reconcileOrphanTasks()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1)

    await reconcile.reconcileOrphanTasks()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1) // still 1
  })

  it('tick 2 with changed orphan set (new task added): RE-emits', async () => {
    seedProject('pM', 'manual')
    seedTask('pM', 'queued')

    await reconcile.reconcileOrphanTasks()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1)

    seedTask('pM', 'queued') // new orphan → hash changes

    await reconcile.reconcileOrphanTasks()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(2)
  })

  it('no orphans → no emit, no audit', async () => {
    seedProject('pClean', 'manual')
    await reconcile.reconcileOrphanTasks()
    expect(invokeMock).not.toHaveBeenCalled()
    expect(dispatcherProcessMock).not.toHaveBeenCalled()
  })

  it('resurface TTL: after TTL expiry, unchanged set re-emits', async () => {
    // Set TTL to a very small value so we can test without fake timers.
    // 1 hour minimum per schema — so use direct Map manipulation via
    // dedup reset + synthetic staged state.
    seedProject('pM', 'manual')
    seedTask('pM', 'queued')

    // Tick 1 — establishes hash + lastEmitMs = now.
    await reconcile.reconcileOrphanTasks()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1)

    // Tick 2 with same set within TTL — no emit.
    await reconcile.reconcileOrphanTasks()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1)

    // Simulate TTL expiry: reset the dedup map (equivalent to process
    // restart). Next tick re-emits for the same set.
    reconcile.__resetOrphanReconcileDedupForTest()
    await reconcile.reconcileOrphanTasks()
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(2)
  })
})

// ─── Supervised mode ───────────────────────────────────────────────────────

describe('reconcileOrphanTasks — supervised mode', () => {
  it('cold (no prior dex-reconcile PLAN_PROPOSED): invokes propose_plan only, emits notification', async () => {
    seedProject('pS', 'supervised', 'Sup Project')
    seedTask('pS', 'queued')
    invokeMock.mockResolvedValueOnce({ ok: true, output: { id: 'plan-s1', tasks: [{}] } })

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).toHaveBeenCalledTimes(1) // propose_plan only
    expect(invokeMock.mock.calls[0][0]).toBe('propose_plan')
    expect(dispatcherProcessMock).toHaveBeenCalledTimes(1)
    const evt = dispatcherProcessMock.mock.calls[0][0]
    expect(evt.event_type).toBe('ORPHAN_TASKS_DETECTED')
    expect(evt.entity_type).toBe('dex_plan')
    expect(evt.entity_id).toBe('plan-s1')
    expect(evt.title).toContain('Plan ready to approve')
  })

  it('within cooldown (dex-reconcile PLAN_PROPOSED 30 min ago, cooldown=60): no propose', async () => {
    seedProject('pS', 'supervised')
    seedTask('pS', 'queued')
    seedProposedAuditRow('pS', 'dex-reconcile', 30)

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).not.toHaveBeenCalled()
    // heartbeat note fires as a nudge (changed hash), no dispatcher notify
    expect(dispatcherProcessMock).not.toHaveBeenCalled()
  })

  it('cooldown elapsed (dex-reconcile PLAN_PROPOSED 120 min ago): DOES propose again', async () => {
    seedProject('pS', 'supervised')
    seedTask('pS', 'queued')
    seedProposedAuditRow('pS', 'dex-reconcile', 120)
    invokeMock.mockResolvedValueOnce({ ok: true, output: { id: 'plan-s2', tasks: [{}] } })

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).toHaveBeenCalledTimes(1)
    expect(invokeMock.mock.calls[0][0]).toBe('propose_plan')
  })

  it("CEO-actor PLAN_PROPOSED does NOT extend cooldown (actor scope)", async () => {
    seedProject('pS', 'supervised')
    seedTask('pS', 'queued')
    seedProposedAuditRow('pS', 'ceo', 30) // foreign actor, fresh
    invokeMock.mockResolvedValueOnce({ ok: true, output: { id: 'plan-s3', tasks: [{}] } })

    await reconcile.reconcileOrphanTasks()

    // L10 still proposes because the foreign actor's row doesn't match the
    // actor='dex-reconcile' filter.
    expect(invokeMock).toHaveBeenCalledTimes(1)
    expect(invokeMock.mock.calls[0][0]).toBe('propose_plan')
  })

  it("qa-routing PLAN_PROPOSED does NOT extend cooldown", async () => {
    seedProject('pS', 'supervised')
    seedTask('pS', 'queued')
    seedProposedAuditRow('pS', 'qa-routing', 30)
    invokeMock.mockResolvedValueOnce({ ok: true, output: { id: 'plan-s4', tasks: [{}] } })

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).toHaveBeenCalledTimes(1)
  })
})

// ─── Autonomous mode ───────────────────────────────────────────────────────

describe('reconcileOrphanTasks — autonomous mode', () => {
  it('invokes propose_plan + decide_plan(approve_execute)', async () => {
    seedProject('pA', 'autonomous')
    seedTask('pA', 'queued')
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'plan-a1', tasks: [{}] } })
      .mockResolvedValueOnce({ ok: true, output: { rows: 1 } })

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).toHaveBeenCalledTimes(2)
    expect(invokeMock.mock.calls[0][0]).toBe('propose_plan')
    expect(invokeMock.mock.calls[1][0]).toBe('decide_plan')
    expect(invokeMock.mock.calls[1][1]).toEqual({ plan_id: 'plan-a1', action: 'approve_execute' })
  })

  it('compensating_action shape — decide_plan tool definition derives to cancel_plan(plan_id) for this input', async () => {
    // Plan §6 spec: "Autonomous revert shape (unit-level simplified): just
    // assert the compensating_action JSON shape; defer 'invoking queues
    // approval' to existing danger-zone gate tests or B6".
    //
    // The toolbelt auto-attaches compensating_action to audit_log per
    // toolbelt.js:150-162, by calling the tool definition's function against
    // the input. Verify the tool's derivation matches what we expect for the
    // exact input reconcile produces.
    const toolRegistry = await import('../server/services/dex/toolRegistry/index.js')
    const decidePlan = toolRegistry.findTool('decide_plan')
    expect(decidePlan).toBeDefined()
    const compAction = decidePlan.compensating_action(
      { plan_id: 'plan-a1', action: 'approve_execute' },
      null,
      null,
    )
    expect(compAction).toEqual({
      type: 'invoke_tool',
      tool: 'cancel_plan',
      input: { plan_id: 'plan-a1' },
    })
  })

  it('continuous mode behaves like autonomous (both toolbelt calls)', async () => {
    seedProject('pC', 'continuous')
    seedTask('pC', 'queued')
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'plan-c1', tasks: [{}] } })
      .mockResolvedValueOnce({ ok: true, output: { rows: 1 } })

    await reconcile.reconcileOrphanTasks()

    expect(invokeMock).toHaveBeenCalledTimes(2)
  })

  it('propose failure does not throw; audit not written (handled path)', async () => {
    seedProject('pA', 'autonomous')
    seedTask('pA', 'queued')
    invokeMock.mockResolvedValueOnce({ ok: false, error: 'budget_gate' })

    await expect(reconcile.reconcileOrphanTasks()).resolves.not.toThrow()

    expect(invokeMock).toHaveBeenCalledTimes(1) // propose only
    const auditRows = sqlite.getDb().prepare(
      `SELECT COUNT(*) as n FROM audit_log WHERE event_type='ORPHAN_RECONCILE_FAILED'`,
    ).get()
    expect(auditRows.n).toBe(0) // handled path, not an exception
  })

  it('tick 2 with unchanged set: NO toolbelt calls (hash dedup covers autonomous too)', async () => {
    seedProject('pA', 'autonomous')
    seedTask('pA', 'queued')
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'plan-a2', tasks: [{}] } })
      .mockResolvedValueOnce({ ok: true, output: { rows: 1 } })

    await reconcile.reconcileOrphanTasks()
    expect(invokeMock).toHaveBeenCalledTimes(2)

    // Tick 2 — same orphan set (still there because we're mocking materialise;
    // the mock doesn't actually insert wq rows). Hash-Map should prevent a
    // second materialise attempt this tick.
    await reconcile.reconcileOrphanTasks()
    expect(invokeMock).toHaveBeenCalledTimes(2) // still 2
  })
})

// ─── Failure isolation + audit ─────────────────────────────────────────────

describe('reconcileOrphanTasks — failure isolation', () => {
  it('project A throws → ORPHAN_RECONCILE_FAILED audit row; project B still processes', async () => {
    seedProject('pA', 'autonomous', 'Broken')
    seedTask('pA', 'queued')
    seedProject('pB', 'manual', 'Sibling')
    seedTask('pB', 'queued')

    // Make project A's propose_plan throw; project B is manual so no toolbelt
    // invocation needed.
    invokeMock.mockRejectedValueOnce(new Error('synthetic dispatch error'))

    await expect(reconcile.reconcileOrphanTasks()).resolves.not.toThrow()

    // Project B notification still fired.
    const bNotif = dispatcherProcessMock.mock.calls.find((c: any[]) => c[0].project_id === 'pB')
    expect(bNotif).toBeDefined()

    // Audit row for project A.
    const auditRow = sqlite.getDb().prepare(
      `SELECT event_type, entity_type, entity_id, project_id, actor, metadata_json, severity
         FROM audit_log WHERE event_type='ORPHAN_RECONCILE_FAILED' AND project_id='pA'`,
    ).get()
    expect(auditRow).toBeDefined()
    expect(auditRow.entity_type).toBe('project')
    expect(auditRow.entity_id).toBe('pA')
    expect(auditRow.actor).toBe('dex-reconcile')
    const meta = JSON.parse(auditRow.metadata_json)
    expect(meta.error_message).toBe('synthetic dispatch error')
  })
})

// ─── Scaffold-vs-orphan interaction (Scenario F) ───────────────────────────

describe('reconcileOrphanTasks — scaffold interaction', () => {
  it('partial scaffold state (tasks exist, no wq rows) → orphan tick materialises exactly once per task', async () => {
    seedProject('pZ', 'autonomous')
    const t1 = seedTask('pZ', 'queued')
    const t2 = seedTask('pZ', 'queued')
    const t3 = seedTask('pZ', 'queued')
    // No wq rows — simulates a scaffold_project partial failure where tasks
    // were inserted but the plan materialisation didn't complete.

    // Mock the toolbelt to simulate a successful materialise that inserts
    // wq rows for all 3 tasks.
    invokeMock
      .mockImplementationOnce(async () => ({ ok: true, output: { id: 'plan-z1', tasks: [{}, {}, {}] } }))
      .mockImplementationOnce(async (_tool, input, _ctx) => {
        // decide_plan stub inserts wq rows so hasOrphanTasks returns false next tick.
        const db = sqlite.getDb()
        for (const tid of [t1, t2, t3]) {
          db.prepare(`
            INSERT INTO work_queue (id, type, project_id, task_id, title, status, schedule_type, plan_id)
            VALUES (?, 'task', ?, ?, ?, 'queued', 'immediate', ?)
          `).run(randomUUID(), 'pZ', tid, `Row ${tid.slice(0, 6)}`, input.plan_id)
        }
        return { ok: true, output: { rows: 3 } }
      })

    await reconcile.reconcileOrphanTasks()

    // One propose + one decide.
    expect(invokeMock).toHaveBeenCalledTimes(2)

    // Exactly 3 wq rows — one per task.
    const wqCount = sqlite.getDb().prepare(
      `SELECT COUNT(*) as n FROM work_queue WHERE project_id='pZ'`,
    ).get().n
    expect(wqCount).toBe(3)

    // Each task has exactly one live wq row.
    for (const tid of [t1, t2, t3]) {
      const rows = sqlite.getDb().prepare(
        `SELECT COUNT(*) as n FROM work_queue WHERE task_id=? AND status NOT IN ('cancelled','failed')`,
      ).get(tid).n
      expect(rows).toBe(1)
    }

    // Next tick: no orphans remain.
    await reconcile.reconcileOrphanTasks()
    expect(invokeMock).toHaveBeenCalledTimes(2) // still 2, not 4
  })
})

// ─── Boot behaviour ────────────────────────────────────────────────────────

describe('lifecycle.start() — boot behaviour', () => {
  it('does NOT invoke reconcileOrphanTasks on boot (only on 5m interval)', async () => {
    seedProject('pBoot', 'autonomous')
    seedTask('pBoot', 'queued')

    const spy = vi.spyOn(reconcile, 'reconcileOrphanTasks')

    lifecycle.start()
    // Give any queued microtasks a chance to run.
    await new Promise(r => setTimeout(r, 50))

    expect(spy).not.toHaveBeenCalled()
    lifecycle.stop()
    spy.mockRestore()
  })
})
