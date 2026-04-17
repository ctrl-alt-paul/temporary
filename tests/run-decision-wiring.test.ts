/**
 * Phase E §02 §4 — integration: stashForRun + recordAttemptStart end-to-end.
 * Verifies the decision_json + engine_used columns are populated on attempt
 * rows when a run is set up in either manual or orchestrated mode.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let attemptLifecycle: any
let runDecision: any
let agentConfigService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-wiring-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  attemptLifecycle = await import('../server/services/attemptLifecycle.js')
  runDecision = await import('../server/services/dex/runDecision.js')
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
  attemptLifecycle.clearPendingDecision('t-wiring-1')
  attemptLifecycle.clearPendingDecision('t-wiring-2')
})

function seed(taskId: string, taskExtras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  db.prepare("INSERT OR IGNORE INTO projects (id, name, stage, build_engine) VALUES ('proj-w', 'Wiring', 'build', 'openclaw')").run()
  const base = {
    id: taskId,
    project_id: 'proj-w',
    department_id: 'engineering',
    title: 'T',
    stage: 'build',
    status: 'queued',
    priority: 'medium',
    task_type: 'feature',
    ...taskExtras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
  return db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
}

describe('runDecision.stashForRun → recordAttemptStart', () => {
  it('manual mode writes decision_json with ceo_manual + engine_used', () => {
    const task = seed('t-wiring-1')
    const project = sqlite.getDb().prepare('SELECT * FROM projects WHERE id = ?').get('proj-w')

    runDecision.stashForRun(task, project, 'openclaw', { mode: 'manual', caller: 'ceo', pinnedOverride: null })

    const attemptId = attemptLifecycle.recordAttemptStart('t-wiring-1', 1, 'session-x', 'main')
    expect(attemptId).toBeTruthy()

    const row = sqlite.getDb().prepare('SELECT decision_json, engine_used, status FROM task_run_attempts WHERE id = ?').get(attemptId) as any
    expect(row.status).toBe('running')
    expect(row.engine_used).toBe('openclaw')
    expect(row.decision_json).toBeTruthy()

    const decision = JSON.parse(row.decision_json)
    expect(decision.decided_by).toBe('ceo_manual')
    expect(decision.scope).toBe('manual')
    expect(decision.signals_considered).toEqual(['stage_setting'])
    expect(decision.chosen.engine).toBe('openclaw')

    attemptLifecycle.clearPendingDecision('t-wiring-1')
  })

  it('orchestrated mode writes a dex decision with full signals', () => {
    const task = seed('t-wiring-2')
    const project = sqlite.getDb().prepare('SELECT * FROM projects WHERE id = ?').get('proj-w')

    runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'orchestrated',
      caller: 'dex',
      pinnedOverride: null,
    })

    const attemptId = attemptLifecycle.recordAttemptStart('t-wiring-2', 1, 'session-y', 'sonnet')
    const row = sqlite.getDb().prepare('SELECT decision_json, engine_used FROM task_run_attempts WHERE id = ?').get(attemptId) as any

    const decision = JSON.parse(row.decision_json)
    expect(decision.decided_by).toBe('dex')
    expect(decision.scope).toBe('orchestrated')
    expect(decision.signals_considered.length).toBeGreaterThan(1)
    expect(decision.signals_considered).toContain('role_default')
    expect(decision.chosen.engine).toBeTruthy()

    attemptLifecycle.clearPendingDecision('t-wiring-2')
  })

  it('subsequent attempts for same task inherit the same decision record', () => {
    const task = seed('t-wiring-3')
    const project = sqlite.getDb().prepare('SELECT * FROM projects WHERE id = ?').get('proj-w')

    runDecision.stashForRun(task, project, 'openclaw', { mode: 'manual', caller: 'ceo', pinnedOverride: null })

    const a1 = attemptLifecycle.recordAttemptStart('t-wiring-3', 1, 's1', 'main')
    const a2 = attemptLifecycle.recordAttemptStart('t-wiring-3', 2, 's1:resume', 'main')

    const row1 = sqlite.getDb().prepare('SELECT decision_json FROM task_run_attempts WHERE id = ?').get(a1) as any
    const row2 = sqlite.getDb().prepare('SELECT decision_json FROM task_run_attempts WHERE id = ?').get(a2) as any
    expect(row1.decision_json).toBe(row2.decision_json)

    attemptLifecycle.clearPendingDecision('t-wiring-3')
  })

  it('clearPendingDecision prevents stamping later attempts', () => {
    const task = seed('t-wiring-4')
    const project = sqlite.getDb().prepare('SELECT * FROM projects WHERE id = ?').get('proj-w')

    runDecision.stashForRun(task, project, 'openclaw', { mode: 'manual', caller: 'ceo', pinnedOverride: null })
    attemptLifecycle.clearPendingDecision('t-wiring-4')

    const a1 = attemptLifecycle.recordAttemptStart('t-wiring-4', 1, 's', 'main')
    const row = sqlite.getDb().prepare('SELECT decision_json, engine_used FROM task_run_attempts WHERE id = ?').get(a1) as any
    expect(row.decision_json).toBeNull()
    expect(row.engine_used).toBeNull()
  })

  it('per-task isolation — stashing for one task does not affect another', () => {
    const taskA = seed('t-wiring-5a')
    // second task with a different id (manual re-seed since beforeEach wiped)
    sqlite.getDb().prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES ('t-wiring-5b', 'proj-w', 'engineering', 'B', 'build', 'queued', 'medium', 'feature')"
    ).run()
    const taskB = sqlite.getDb().prepare('SELECT * FROM tasks WHERE id = ?').get('t-wiring-5b')
    const project = sqlite.getDb().prepare('SELECT * FROM projects WHERE id = ?').get('proj-w')

    runDecision.stashForRun(taskA, project, 'openclaw', { mode: 'manual', caller: 'ceo', pinnedOverride: null })
    // no stash for taskB

    const aA = attemptLifecycle.recordAttemptStart('t-wiring-5a', 1, 'sA', 'main')
    const aB = attemptLifecycle.recordAttemptStart('t-wiring-5b', 1, 'sB', 'main')

    const rowA = sqlite.getDb().prepare('SELECT decision_json FROM task_run_attempts WHERE id = ?').get(aA) as any
    const rowB = sqlite.getDb().prepare('SELECT decision_json FROM task_run_attempts WHERE id = ?').get(aB) as any
    expect(rowA.decision_json).toBeTruthy()
    expect(rowB.decision_json).toBeNull()

    attemptLifecycle.clearPendingDecision('t-wiring-5a')
  })
})
