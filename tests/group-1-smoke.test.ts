/**
 * Phase E Group 1 smoke tests (§12 §5 items #1 and #5).
 *
 * These exercise the full governance spine end-to-end without booting the
 * OC gateway or CLI engines: seed a task, drive it through the decision
 * stash + attempt lifecycle, trigger a veto, resolve it, verify the state
 * at each step matches the spec's CEO-visible surface.
 *
 * What they prove:
 *   #1 Manual run:        ceo_manual decision, no veto, no orchestrated signals
 *   #5 Quality-floor veto: forced tier below role floor → veto → paused →
 *                          CEO approve_higher_tier → back to queued with
 *                          ceo_upgraded override preserved in decision_json
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let attemptLifecycle: any
let runDecision: any
let vetoResolver: any
let agentConfigService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-smoke-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  attemptLifecycle = await import('../server/services/attemptLifecycle.js')
  runDecision = await import('../server/services/dex/runDecision.js')
  vetoResolver = await import('../server/services/dex/vetoResolver.js')
  agentConfigService = await import('../server/services/agentConfigService.js')
  agentConfigService.loadAll()
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_run_attempts').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
})

function seedFixture(taskExtras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  db.prepare("INSERT INTO projects (id, name, stage, build_engine) VALUES ('proj-smoke', 'Smoke', 'build', 'openclaw')").run()
  const base = {
    id: 'task-smoke',
    project_id: 'proj-smoke',
    department_id: 'engineering',
    title: 'Fixture task',
    stage: 'build',
    status: 'queued',
    priority: 'medium',
    task_type: 'feature',
    ...taskExtras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
  return {
    task: db.prepare('SELECT * FROM tasks WHERE id = ?').get('task-smoke'),
    project: db.prepare("SELECT * FROM projects WHERE id = 'proj-smoke'").get(),
  }
}

// ─── §12 §5 #1 — Manual run ────────────────────────────────────────────────

describe('smoke #1 — manual "Run task" on the fixture project', () => {
  it('produces a ceo_manual decision record, no veto, no orchestrated signals', () => {
    const { task, project } = seedFixture()

    // Simulate what runTask does when CEO presses the button.
    const result = runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'manual',
      caller: 'ceo',
      pinnedOverride: null,
    })
    expect(result.veto).toBeNull() // no veto in manual mode ever

    // The attempt row created by recordAttemptStart inherits the stashed record.
    const attemptId = attemptLifecycle.recordAttemptStart(task.id, 1, 'session-smoke-1', 'main')

    const row = sqlite.getDb().prepare('SELECT decision_json, engine_used, status FROM task_run_attempts WHERE id = ?').get(attemptId) as any
    expect(row.status).toBe('running')
    expect(row.engine_used).toBe('openclaw')

    const decision = JSON.parse(row.decision_json)
    // Spec §02 §4.4: manual → decided_by=ceo_manual, signals=['stage_setting']
    expect(decision.decided_by).toBe('ceo_manual')
    expect(decision.scope).toBe('manual')
    expect(decision.signals_considered).toEqual(['stage_setting'])
    // Spec §02 §4.5: no dry-run brief, no alternatives, no specialist judgment
    expect(decision.alternatives_considered).toEqual([])
    expect(decision.veto).toBeNull()
    expect(decision.override).toBeNull()
    expect(decision.confidence).toBe('high')

    attemptLifecycle.clearPendingDecision(task.id)
  })
})

// ─── §12 §5 #5 — Quality-floor veto → CEO approves higher tier → resumes ──

describe('smoke #5 — tier-3 on integration task → veto → approve_higher_tier', () => {
  it('vetoes, pauses, resolves, and preserves the full audit trail', () => {
    // stride has task_type_caps for integration not set in the Phase B seed
    // (caps map: {"deploy":2,"readme":2,"launch-copy":3}). To exercise the
    // pairing-forbidden signal on an integration task we use the 'deploy'
    // task_type whose cap=2 forbids tier-3. The narrative is the same:
    // specialist refuses a cheap tier for a task that needs more capability.
    const { task, project } = seedFixture({ task_type: 'deploy' })

    // 1) CEO pins a tier-3 engine for this run — forces the resolver to
    //    evaluate tier-3 for a task_type whose specialist cap is tier-2.
    // stride tier-3 ladder entry is openclaw/codex-5.4 — pinning that forces
    // the resolver to pick tier-3 for a task_type whose cap is tier-2, which
    // the specialist rejects (pairing_forbidden).
    const pinned = { engine: 'openclaw', model: 'codex-5.4', scope: 'pinned_run_only' as const }

    // 2) Orchestrated path fires specialist veto.
    const r1 = runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'orchestrated',
      caller: 'dex',
      pinnedOverride: pinned,
    })
    expect(r1.veto).toBeTruthy()
    expect(r1.veto.triggered_signal).toBe('pairing_forbidden')
    expect(r1.record.signals_considered).toContain('quality_floor_veto')
    expect(r1.record.scope).toBe('pinned_run_only')

    // 3) Simulate runTask's short-circuit: create the attempt row (inherits
    //    the vetoed decision) and transition status. In prod this is done by
    //    pauseTaskForVeto, which also emits the notification.
    const attemptId = attemptLifecycle.recordAttemptStart(task.id, 1, 'session-smoke-5', 'main')
    sqlite.getDb().prepare("UPDATE tasks SET status = 'paused_quality_floor' WHERE id = ?").run(task.id)
    attemptLifecycle.clearPendingDecision(task.id)

    const beforeRow = sqlite.getDb().prepare('SELECT t.status, tra.decision_json FROM tasks t LEFT JOIN task_run_attempts tra ON tra.task_id = t.id WHERE t.id = ?').get(task.id) as any
    expect(beforeRow.status).toBe('paused_quality_floor')
    const vetoDecision = JSON.parse(beforeRow.decision_json)
    expect(vetoDecision.veto.triggered_signal).toBe('pairing_forbidden')

    // 4) CEO chooses "approve_higher_tier". POST /api/tasks/:id/resolve-veto
    //    invokes vetoResolver.resolveVeto under the hood.
    const resolve = vetoResolver.resolveVeto(task.id, 'approve_higher_tier', { upgraded_tier: 2 })
    expect(resolve.new_status).toBe('queued')
    expect(resolve.override.type).toBe('ceo_upgraded')
    expect(resolve.override.upgraded_tier).toBe(2)

    // 5) Verify task is back to queued, decision_json contains BOTH the
    //    original veto + the ceo_upgraded override (spec §01 §4.2 audit trail).
    const afterRow = sqlite.getDb().prepare("SELECT status FROM tasks WHERE id = ?").get(task.id) as any
    expect(afterRow.status).toBe('queued')

    const attempt = sqlite.getDb().prepare('SELECT decision_json FROM task_run_attempts WHERE id = ?').get(attemptId) as any
    const finalDecision = JSON.parse(attempt.decision_json)
    expect(finalDecision.veto.triggered_signal).toBe('pairing_forbidden') // preserved
    expect(finalDecision.override.type).toBe('ceo_upgraded')              // added
    expect(finalDecision.override.upgraded_tier).toBe(2)
    expect(finalDecision.override.at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('alternate path: CEO chooses force_run with a rationale', () => {
    const { task, project } = seedFixture({ task_type: 'deploy' })
    // stride tier-3 ladder entry is openclaw/codex-5.4 — pinning that forces
    // the resolver to pick tier-3 for a task_type whose cap is tier-2, which
    // the specialist rejects (pairing_forbidden).
    const pinned = { engine: 'openclaw', model: 'codex-5.4', scope: 'pinned_run_only' as const }

    const r1 = runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'orchestrated', caller: 'dex', pinnedOverride: pinned,
    })
    expect(r1.veto).toBeTruthy()

    attemptLifecycle.recordAttemptStart(task.id, 1, 'session-smoke-5b', 'main')
    sqlite.getDb().prepare("UPDATE tasks SET status = 'paused_quality_floor' WHERE id = ?").run(task.id)
    attemptLifecycle.clearPendingDecision(task.id)

    const resolve = vetoResolver.resolveVeto(task.id, 'force_run', {
      rationale: 'Prototype, I accept the quality risk for this run.',
    })
    expect(resolve.new_status).toBe('queued')
    expect(resolve.override.type).toBe('ceo_forced')
    expect(resolve.override.quality_risk).toBe(true)
    expect(resolve.override.rationale).toMatch(/prototype/i)
  })

  it('alternate path: CEO chooses wait_credits', () => {
    const { task, project } = seedFixture({ task_type: 'deploy' })
    // stride tier-3 ladder entry is openclaw/codex-5.4 — pinning that forces
    // the resolver to pick tier-3 for a task_type whose cap is tier-2, which
    // the specialist rejects (pairing_forbidden).
    const pinned = { engine: 'openclaw', model: 'codex-5.4', scope: 'pinned_run_only' as const }

    runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'orchestrated', caller: 'dex', pinnedOverride: pinned,
    })
    attemptLifecycle.recordAttemptStart(task.id, 1, 'session-smoke-5c', 'main')
    sqlite.getDb().prepare("UPDATE tasks SET status = 'paused_quality_floor' WHERE id = ?").run(task.id)
    attemptLifecycle.clearPendingDecision(task.id)

    const resolve = vetoResolver.resolveVeto(task.id, 'wait_credits')
    expect(resolve.new_status).toBe('paused_credits')
    expect(resolve.override.type).toBe('ceo_waited')

    const row = sqlite.getDb().prepare("SELECT status FROM tasks WHERE id = ?").get(task.id) as any
    expect(row.status).toBe('paused_credits')
  })
})

// ─── Governance cascade sanity check ───────────────────────────────────────

describe('smoke — authority cascade resolves per §01 §2', () => {
  it('CEO wildcard matches any action; dex approve_gate escalates by default', async () => {
    const authority = await import('../server/services/dex/authorityService.js')

    const ceo = authority.resolve({ action: 'any_novel_action', role: 'ceo' })
    expect(ceo.resolution).toBe('auto')

    const dexApprove = authority.resolve({ action: 'approve_gate', role: 'dex' })
    expect(dexApprove.resolution).toBe('escalate')

    const dexDowngrade = authority.resolve({ action: 'tier_downgrade', role: 'dex' })
    expect(dexDowngrade.resolution).toBe('auto')
  })
})
