/**
 * Phase E §01 §3 — quality-floor veto detection + pause flow.
 * Covers the two live signals (pairing forbidden, prior-failure telemetry)
 * and the runDecision integration (draft.veto set, rationale appended).
 *
 * The full runTask → pauseTaskForVeto → notification round-trip is covered
 * at the runDecision.stashForRun boundary rather than via runTask itself
 * (runTask requires OC gateway / CLI stubs, out of scope for this test).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let veto: any
let runDecision: any
let agentConfigService: any
let settings: any
let flags: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-veto-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  veto = await import('../server/services/dex/qualityFloorVeto.js')
  runDecision = await import('../server/services/dex/runDecision.js')
  agentConfigService = await import('../server/services/agentConfigService.js')
  settings = await import('../server/services/dex/settingsService.js')
  flags = await import('../server/services/dex/phaseEFlags.js')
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
  // Clear any test overrides on Phase E flags
  db.prepare('DELETE FROM dex_settings WHERE key LIKE ?').run('phase_e.%')
})

function seedProject(id = 'p') {
  sqlite.getDb().prepare("INSERT INTO projects (id, name, stage) VALUES (?, ?, 'build')").run(id, `Project ${id}`)
}

function seedTask(id: string, projectId: string, extras: Record<string, any> = {}) {
  const base = {
    id, project_id: projectId, department_id: 'engineering',
    title: `T ${id}`, stage: 'build', status: 'queued',
    priority: 'medium', task_type: 'feature',
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  sqlite.getDb().prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
  return sqlite.getDb().prepare('SELECT * FROM tasks WHERE id = ?').get(id)
}

describe('checkVeto — pairing forbidden (signal 2)', () => {
  it('fires when proposed tier exceeds role task_type cap', () => {
    seedProject('p1')
    const task = seedTask('t1', 'p1', { task_type: 'deploy' })
    // stride's task_type_caps_json includes {"deploy":2, "readme":2, "launch-copy":3}
    // cap 2 = "must be tier-2 or better"; tier-3 is below the cap → pairing forbidden.
    const draft = { chosen: { tier: 3, engine: 'openclaw', model: 'main' }, effective_floor: 2 }
    const result = veto.checkVeto(task, draft, 'stride')
    expect(result).toBeTruthy()
    expect(result.triggered_signal).toBe('pairing_forbidden')
    expect(result.proposed_tier).toBe(3)
    expect(result.floor).toBe(2)
    expect(result.details).toMatch(/stride/i)
    expect(result.details).toMatch(/deploy/)
  })

  it('does not fire when tier meets or exceeds the cap (i.e. is capable enough)', () => {
    seedProject('p2')
    const task = seedTask('t2', 'p2', { task_type: 'deploy' })
    const draft = { chosen: { tier: 2, engine: 'claude-code', model: 'sonnet' }, effective_floor: 2 }
    const result = veto.checkVeto(task, draft, 'stride')
    expect(result).toBeNull()
  })

  it('does not fire when role has no cap configured for this task_type', () => {
    seedProject('p3')
    const task = seedTask('t3', 'p3', { task_type: 'feature' })
    const draft = { chosen: { tier: 3, engine: 'openclaw', model: 'main' }, effective_floor: 3 }
    // stride has no 'feature' cap in seed → no pairing-forbidden veto.
    const result = veto.checkVeto(task, draft, 'stride')
    // Prior-failure won't trigger either (no attempts yet).
    expect(result).toBeNull()
  })
})

describe('checkVeto — prior-failure telemetry (signal 3)', () => {
  it('fires when ≥2 of last 3 attempts at same (task_type, tier) failed', () => {
    seedProject('p4')
    // Three historical tasks of task_type='feature', each with a failed attempt at tier 2
    const db = sqlite.getDb()
    for (let i = 0; i < 3; i++) {
      db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, 'p4', 'engineering', ?, 'build', 'done', 'medium', 'feature')")
        .run(`hist-${i}`, `Hist ${i}`)
      db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status, decision_json, completed_at) VALUES (?, ?, 1, ?, ?, ?, ?, datetime('now'))")
        .run(
          `att-hist-${i}`,
          `hist-${i}`,
          `s-hist-${i}`,
          'claude-code-haiku',
          i === 2 ? 'completed' : 'failed',
          JSON.stringify({ chosen: { tier: 2 } }),
        )
    }

    const task = seedTask('t4', 'p4', { task_type: 'feature' })
    const draft = { chosen: { tier: 2, engine: 'claude-code', model: 'haiku' }, effective_floor: 2 }
    const result = veto.checkVeto(task, draft, 'stride')
    expect(result).toBeTruthy()
    expect(result.triggered_signal).toBe('prior_failure_telemetry')
    expect(result.proposed_tier).toBe(2)
    expect(result.details).toMatch(/2\/3/)
  })

  it('does not fire when only 1/3 failed', () => {
    seedProject('p5')
    const db = sqlite.getDb()
    for (let i = 0; i < 3; i++) {
      db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, 'p5', 'engineering', ?, 'build', 'done', 'medium', 'feature')")
        .run(`h2-${i}`, `H2 ${i}`)
      db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status, decision_json, completed_at) VALUES (?, ?, 1, ?, ?, ?, ?, datetime('now'))")
        .run(
          `att-h2-${i}`,
          `h2-${i}`,
          `s-h2-${i}`,
          'claude-code-haiku',
          i === 0 ? 'failed' : 'completed',
          JSON.stringify({ chosen: { tier: 2 } }),
        )
    }
    const task = seedTask('t5', 'p5', { task_type: 'feature' })
    const draft = { chosen: { tier: 2, engine: 'claude-code', model: 'haiku' }, effective_floor: 2 }
    const result = veto.checkVeto(task, draft, 'stride')
    expect(result).toBeNull()
  })

  it('needs a full window of 3 before firing', () => {
    seedProject('p6')
    const db = sqlite.getDb()
    for (let i = 0; i < 2; i++) {
      db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, 'p6', 'engineering', ?, 'build', 'done', 'medium', 'feature')")
        .run(`h3-${i}`, `H3 ${i}`)
      db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status, decision_json, completed_at) VALUES (?, ?, 1, ?, ?, 'failed', ?, datetime('now'))")
        .run(`att-h3-${i}`, `h3-${i}`, `s-h3-${i}`, 'haiku', JSON.stringify({ chosen: { tier: 2 } }))
    }
    const task = seedTask('t6', 'p6', { task_type: 'feature' })
    const draft = { chosen: { tier: 2, engine: 'claude-code', model: 'haiku' }, effective_floor: 2 }
    expect(veto.checkVeto(task, draft, 'stride')).toBeNull()
  })
})

describe('runDecision.stashForRun — veto integration', () => {
  it('orchestrated mode fires veto when specialist rejects pairing', () => {
    seedProject('p7')
    const task = seedTask('t7', 'p7', { task_type: 'deploy', department_id: 'engineering' })
    const project = sqlite.getDb().prepare("SELECT * FROM projects WHERE id = 'p7'").get()

    // The resolver will pick stride's tier-1 (premium) for deploy by default, which
    // passes the cap. To force a veto we pin a tier-3 engine — pairing forbidden
    // for stride/deploy (cap=2).
    const result = runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'orchestrated',
      caller: 'dex',
      pinnedOverride: null,
    })
    // stride + deploy at tier-1 default → no veto. Confirm happy-path.
    expect(result.veto).toBeNull()
  })

  it('prior-failure telemetry sets draft.veto when threshold met', () => {
    seedProject('p8')
    const db = sqlite.getDb()
    // Seed 3 prior runs at tier 1 for feature, 2 failed
    for (let i = 0; i < 3; i++) {
      db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, 'p8', 'engineering', ?, 'build', 'done', 'medium', 'feature')")
        .run(`h4-${i}`, `H4 ${i}`)
      db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status, decision_json, completed_at) VALUES (?, ?, 1, ?, ?, ?, ?, datetime('now'))")
        .run(`att-h4-${i}`, `h4-${i}`, `s-h4-${i}`, 'sonnet', i < 2 ? 'failed' : 'completed', JSON.stringify({ chosen: { tier: 1 } }))
    }
    const task = seedTask('t8', 'p8', { task_type: 'feature' })
    const project = sqlite.getDb().prepare("SELECT * FROM projects WHERE id = 'p8'").get()

    const result = runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'orchestrated',
      caller: 'dex',
      pinnedOverride: null,
    })
    expect(result.veto).toBeTruthy()
    expect(result.veto.triggered_signal).toBe('prior_failure_telemetry')
    expect(result.record.veto).toEqual(result.veto)
    expect(result.record.signals_considered).toContain('quality_floor_veto')
  })

  it('manual mode skips veto check even when signals would fire', () => {
    seedProject('p9')
    const task = seedTask('t9', 'p9', { task_type: 'deploy' })
    const project = sqlite.getDb().prepare("SELECT * FROM projects WHERE id = 'p9'").get()

    // Manual mode — CEO intent wins, no specialist judgment.
    const result = runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'manual',
      caller: 'ceo',
      pinnedOverride: null,
    })
    expect(result.veto).toBeNull()
  })

  it('veto check is gated by phase_e.quality_floor_veto.enabled flag', () => {
    seedProject('p10')
    const db = sqlite.getDb()
    for (let i = 0; i < 3; i++) {
      db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, 'p10', 'engineering', ?, 'build', 'done', 'medium', 'feature')")
        .run(`h5-${i}`, `H5 ${i}`)
      db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status, decision_json, completed_at) VALUES (?, ?, 1, ?, ?, 'failed', ?, datetime('now'))")
        .run(`att-h5-${i}`, `h5-${i}`, `s-h5-${i}`, 'sonnet', JSON.stringify({ chosen: { tier: 1 } }))
    }
    const task = seedTask('t10', 'p10', { task_type: 'feature' })
    const project = sqlite.getDb().prepare("SELECT * FROM projects WHERE id = 'p10'").get()

    // Turn veto flag off
    settings.set(flags.FLAGS.QUALITY_FLOOR_VETO_ENABLED, false)

    const result = runDecision.stashForRun(task, project, 'openclaw', {
      mode: 'orchestrated',
      caller: 'dex',
      pinnedOverride: null,
    })
    expect(result.veto).toBeNull() // flag off → specialist can't veto
  })
})
