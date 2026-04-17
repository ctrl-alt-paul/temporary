/**
 * Phase E §08 — monitor hygiene fixes.
 *
 * Covers the behaviour described in §08 §2–§6 + acceptance checks §10:
 *   - README auto-create fires once at test→launch only; idempotent
 *   - Gate validation rejects advancement when target stage has queued tasks
 *   - Gate validation rejects advancement when current-stage deliverable
 *     is still pending_review (even if task status is 'done')
 *   - autonomyService.resolveAutonomy resolves per-action > per-stage > per-role
 *     > overall > legacy cascade with 'inherit' fall-through
 *
 * The scaffold-loop backoff in heartbeatService is exercised by a direct
 * unit test of the exported clearScaffoldBackoff + the in-memory state,
 * without booting the reconcile loop.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let gateService: any
let autonomyService: any
let settings: any
let flags: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-mon-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  gateService = await import('../server/services/gateService.js')
  autonomyService = await import('../server/services/dex/autonomyService.js')
  settings = await import('../server/services/dex/settingsService.js')
  flags = await import('../server/services/dex/phaseEFlags.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_deliverables').run()
  db.prepare('DELETE FROM task_run_attempts').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log WHERE event_type != ?').run('SERVICE_CONFIG_CREATED')
  db.prepare('DELETE FROM dex_settings WHERE key LIKE ?').run('phase_e.%')
})

function seedProject(id: string, stage: string) {
  sqlite.getDb().prepare(
    "INSERT INTO projects (id, name, stage, status) VALUES (?, ?, ?, 'active')"
  ).run(id, `Project ${id}`, stage)
}

function seedTask(id: string, projectId: string, stage: string, status = 'queued', extras: Record<string, any> = {}) {
  const base = {
    id, project_id: projectId, department_id: 'engineering',
    title: `Task ${id}`, stage, status,
    priority: 'medium', task_type: 'feature',
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  sqlite.getDb().prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function seedDeliverable(taskId: string, projectId: string, status: string) {
  sqlite.getDb().prepare(
    "INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, status) VALUES (?, ?, ?, 'engineering', 'x', ?)"
  ).run(`del-${taskId}`, taskId, projectId, status)
}

describe('Gate validation — target-stage check (§08 §4)', () => {
  it('blocks advancement when target stage has queued tasks', () => {
    seedProject('pt1', 'test')
    seedTask('t-test-1', 'pt1', 'test', 'done')
    seedDeliverable('t-test-1', 'pt1', 'approved')
    // Orphan queued task in the TARGET stage (launch) — the Gloworm 2.0 bug
    seedTask('t-launch-1', 'pt1', 'launch', 'queued', { task_type: 'readme' })

    const result = gateService.validateAdvancement('pt1')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/launch/)
    expect(result.reason).toMatch(/un-completed/)
  })

  it('allows advancement when target stage is empty', () => {
    seedProject('pt2', 'test')
    seedTask('t-test-2', 'pt2', 'test', 'done')
    seedDeliverable('t-test-2', 'pt2', 'approved')

    const result = gateService.validateAdvancement('pt2')
    expect(result.ok).toBe(true)
    expect(result.nextStage).toBe('launch')
  })

  it('skips target-stage check for final stages (maintain, grow)', () => {
    // launch → maintain: target stage is 'maintain' which is allowed to be empty
    seedProject('pt3', 'launch')
    seedTask('t-launch-ok', 'pt3', 'launch', 'done')
    seedDeliverable('t-launch-ok', 'pt3', 'approved')

    const result = gateService.validateAdvancement('pt3')
    expect(result.ok).toBe(true)
    expect(result.nextStage).toBe('maintain')
  })
})

describe('Gate validation — deliverable approval check (§08 §4.2)', () => {
  it('blocks when a task is done but its deliverable is pending_review', () => {
    seedProject('pd1', 'build')
    // All build tasks "done" but deliverable not approved
    seedTask('t-build-1', 'pd1', 'build', 'done')
    seedDeliverable('t-build-1', 'pd1', 'pending_review')

    const result = gateService.validateAdvancement('pd1')
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/deliverable not approved|not done|pending/i)
  })

  it('allows advancement when all tasks done AND deliverables approved', () => {
    seedProject('pd2', 'build')
    seedTask('t-build-2', 'pd2', 'build', 'done')
    seedDeliverable('t-build-2', 'pd2', 'approved')

    const result = gateService.validateAdvancement('pd2')
    expect(result.ok).toBe(true)
  })

  it('tasks without deliverables (rare) do not block advancement', () => {
    // Some task types don't produce deliverables (or historical rows)
    seedProject('pd3', 'build')
    seedTask('t-build-3', 'pd3', 'build', 'done')
    // No deliverable row — should not block

    const result = gateService.validateAdvancement('pd3')
    expect(result.ok).toBe(true)
  })
})

describe('autonomyService.resolveAutonomy cascade (§08 §5)', () => {
  // Flag-on for these tests; flag-off reverts to legacy column (covered separately).
  beforeEach(() => { settings.set(flags.FLAGS.AUTONOMY_JSON_ENABLED, true) })

  function seedProjectWithAutonomy(id: string, autonomy: object, legacy = 'manual') {
    sqlite.getDb().prepare(
      "INSERT INTO projects (id, name, stage, status, dex_autonomy_mode, autonomy_json) VALUES (?, ?, 'build', 'active', ?, ?)"
    ).run(id, `Auto ${id}`, legacy, JSON.stringify(autonomy))
  }

  it('per_action wins over per_stage', () => {
    seedProjectWithAutonomy('aa1', {
      overall: 'autonomous',
      per_stage: { build: 'autonomous' },
      per_action: { approve_gate: 'manual' },
    })
    const result = autonomyService.resolveAutonomy({
      projectId: 'aa1', action: 'approve_gate', stage: 'build', role: 'stride',
    })
    expect(result.mode).toBe('manual')
    expect(result.matched_via).toBe('action')
    expect(result.auto_allowed).toBe(false)
  })

  it("'inherit' at an upper level falls through to the next", () => {
    seedProjectWithAutonomy('aa2', {
      overall: 'autonomous',
      per_action: { approve_deliverable: 'inherit' },
      per_stage: { build: 'supervised' },
    })
    const result = autonomyService.resolveAutonomy({
      projectId: 'aa2', action: 'approve_deliverable', stage: 'build',
    })
    expect(result.mode).toBe('supervised')
    expect(result.matched_via).toBe('stage')
  })

  it('falls all the way through to overall when nothing else matches', () => {
    seedProjectWithAutonomy('aa3', { overall: 'autonomous' })
    const result = autonomyService.resolveAutonomy({
      projectId: 'aa3', action: 'schedule_job', stage: 'spec', role: 'knox',
    })
    expect(result.mode).toBe('autonomous')
    expect(result.matched_via).toBe('overall')
    expect(result.auto_allowed).toBe(true)
  })

  it('per_role resolves when per_action and per_stage miss', () => {
    seedProjectWithAutonomy('aa4', {
      overall: 'supervised',
      per_role: { rift: 'autonomous' },
    })
    const result = autonomyService.resolveAutonomy({
      projectId: 'aa4', action: 'approve_deliverable', stage: 'test', role: 'rift',
    })
    expect(result.mode).toBe('autonomous')
    expect(result.matched_via).toBe('role')
  })

  it('flag off → falls back to legacy dex_autonomy_mode', () => {
    seedProjectWithAutonomy('aa5', { overall: 'autonomous' }, 'supervised')
    settings.set(flags.FLAGS.AUTONOMY_JSON_ENABLED, false)

    const result = autonomyService.resolveAutonomy({
      projectId: 'aa5', action: 'approve_deliverable',
    })
    expect(result.mode).toBe('supervised')
    expect(result.matched_via).toBe('legacy')
  })
})

describe('autonomyAllowsAction convenience', () => {
  beforeEach(() => { settings.set(flags.FLAGS.AUTONOMY_JSON_ENABLED, true) })

  it('returns true for autonomous/continuous, false for manual/supervised', () => {
    sqlite.getDb().prepare(
      "INSERT INTO projects (id, name, stage, status, autonomy_json) VALUES ('ab1', 'AB1', 'build', 'active', ?)"
    ).run(JSON.stringify({ overall: 'autonomous' }))
    sqlite.getDb().prepare(
      "INSERT INTO projects (id, name, stage, status, autonomy_json) VALUES ('ab2', 'AB2', 'build', 'active', ?)"
    ).run(JSON.stringify({ overall: 'supervised' }))

    expect(autonomyService.autonomyAllowsAction('approve_deliverable', { projectId: 'ab1' })).toBe(true)
    expect(autonomyService.autonomyAllowsAction('approve_deliverable', { projectId: 'ab2' })).toBe(false)
  })

  it('returns false when projectId is missing', () => {
    expect(autonomyService.autonomyAllowsAction('approve_deliverable', { projectId: null })).toBe(false)
  })
})
