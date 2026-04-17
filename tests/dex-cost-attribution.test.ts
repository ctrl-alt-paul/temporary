/**
 * Phase E §11-A — cost attribution service tests.
 * Covers: applyCostToProject, checkCostDrift (no drift, drift, missing
 * expected), getProjectCost, getStageBreakdown.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let costAttribution: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-cost-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  costAttribution = await import('../server/services/dex/costAttributionService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_run_attempts').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
}

function insertProject(id: string) {
  sqlite.getDb().prepare(
    'INSERT INTO projects (id, name, stage, total_cost_usd) VALUES (?, ?, ?, 0)',
  ).run(id, `Project ${id}`, 'build')
}

function insertTask(id: string, projectId: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base = {
    id,
    project_id: projectId,
    department_id: 'engineering',
    title: `Task ${id}`,
    stage: extras.stage || 'build',
    status: 'queued',
    priority: 'medium',
    task_type: 'feature',
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function insertAttempt(taskId: string, opts: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const id = `att-${taskId}-${Math.random().toString(36).slice(2)}`
  db.prepare(`
    INSERT INTO task_run_attempts
      (id, task_id, attempt, started_at, status, cost_usd, decision_json)
    VALUES (?, ?, 1, datetime('now'), ?, ?, ?)
  `).run(id, taskId, opts.status || 'succeeded', opts.cost_usd || 0, opts.decision ? JSON.stringify(opts.decision) : null)
  return id
}

beforeEach(() => resetWorld())

// ─── applyCostToProject ───────────────────────────────────────────────────

describe('applyCostToProject', () => {
  it('adds cost to the project total', () => {
    insertProject('pC1')
    insertTask('t1', 'pC1')
    const result = costAttribution.applyCostToProject('t1', 0.25)
    expect(result.ok).toBe(true)
    expect(result.total_cost_usd).toBeCloseTo(0.25)
  })

  it('accumulates across multiple calls', () => {
    insertProject('pC2')
    insertTask('t2', 'pC2')
    costAttribution.applyCostToProject('t2', 0.10)
    costAttribution.applyCostToProject('t2', 0.20)
    const row = sqlite.getDb().prepare('SELECT total_cost_usd, cost_updated_at FROM projects WHERE id = ?').get('pC2')
    expect(row.total_cost_usd).toBeCloseTo(0.30)
    expect(row.cost_updated_at).toBeTruthy()
  })

  it('no-ops when task has no project_id or cost is invalid', () => {
    expect(costAttribution.applyCostToProject('unknown', 0.10).ok).toBe(false)
    insertProject('pC3')
    insertTask('t3', 'pC3')
    expect(costAttribution.applyCostToProject('t3', 0).ok).toBe(false)
    expect(costAttribution.applyCostToProject('t3', -1).ok).toBe(false)
  })
})

// ─── checkCostDrift ───────────────────────────────────────────────────────

describe('checkCostDrift', () => {
  it('flags drift when actual >= 2× expected', () => {
    insertProject('pD1')
    insertTask('d1', 'pD1')
    const attemptId = insertAttempt('d1', {
      cost_usd: 1.0,
      decision: { chosen: { expected_cost_usd: 0.40 } },
    })
    const result = costAttribution.checkCostDrift(attemptId)
    expect(result.drift).toBe(true)
    expect(result.ratio).toBeCloseTo(2.5)
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'COST_DRIFT' AND entity_id = ?",
    ).get(attemptId)
    expect(audit).toBeDefined()
  })

  it('no drift when actual < 2× expected', () => {
    insertProject('pD2')
    insertTask('d2', 'pD2')
    const attemptId = insertAttempt('d2', {
      cost_usd: 0.60,
      decision: { chosen: { expected_cost_usd: 0.40 } },
    })
    const result = costAttribution.checkCostDrift(attemptId)
    expect(result.drift).toBe(false)
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'COST_DRIFT'",
    ).get()
    expect(audit).toBeUndefined()
  })

  it('returns drift=false when expected is missing', () => {
    insertProject('pD3')
    insertTask('d3', 'pD3')
    const attemptId = insertAttempt('d3', { cost_usd: 1.0 })
    const result = costAttribution.checkCostDrift(attemptId)
    expect(result.drift).toBe(false)
    expect(result.expected).toBeNull()
  })
})

// ─── getProjectCost + getStageBreakdown ───────────────────────────────────

describe('query helpers', () => {
  it('getProjectCost returns total + updated_at', () => {
    insertProject('pQ1')
    insertTask('q1', 'pQ1')
    costAttribution.applyCostToProject('q1', 0.50)
    const row = costAttribution.getProjectCost('pQ1')
    expect(row.total_cost_usd).toBeCloseTo(0.50)
    expect(row.cost_updated_at).toBeTruthy()
  })

  it('getStageBreakdown groups by stage with cost + attempts', () => {
    insertProject('pQ2')
    insertTask('sb1', 'pQ2', { stage: 'build' })
    insertTask('sb2', 'pQ2', { stage: 'test' })
    insertTask('sb3', 'pQ2', { stage: 'build' })
    insertAttempt('sb1', { cost_usd: 0.10, status: 'succeeded' })
    insertAttempt('sb2', { cost_usd: 0.20, status: 'succeeded' })
    insertAttempt('sb3', { cost_usd: 0.30, status: 'succeeded' })
    const breakdown = costAttribution.getStageBreakdown('pQ2')
    const build = breakdown.find((r: any) => r.stage === 'build')
    const test = breakdown.find((r: any) => r.stage === 'test')
    expect(build.cost_usd).toBeCloseTo(0.40)
    expect(build.attempts).toBe(2)
    expect(test.cost_usd).toBeCloseTo(0.20)
    expect(test.attempts).toBe(1)
  })
})
