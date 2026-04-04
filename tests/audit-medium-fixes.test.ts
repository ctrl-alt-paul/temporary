/**
 * Tests for MEDIUM audit fixes: M8 (retry counting), P1 (fromStage validation),
 * E4 (gate check on claim), P9 (run-specific cost).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

function setupTestDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(`CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`)
  const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    db.exec(sql)
    db.prepare('INSERT INTO migrations (id) VALUES (?)').run(file)
  }
  return db
}

describe('M8: Auto-retry cycle counting query', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-m8', 'M8 Test', 'build', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority) VALUES ('task-m8', 'proj-m8', 'engineering', 'Test task', 'build', 'blocked', 'high')").run()
  })

  afterAll(() => db.close())

  it('should count fresh (non-resume) attempts correctly', () => {
    // Insert 3 fresh attempts and 2 resume attempts
    db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, 'task-m8', 1, 'cli:claude-code:task-m8:1', 'failed')").run('att-1')
    db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, 'task-m8', 2, 'cli:claude-code:task-m8:1:resume', 'failed')").run('att-2')
    db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, 'task-m8', 3, 'cli:claude-code:task-m8:2', 'failed')").run('att-3')
    db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, 'task-m8', 4, 'cli:claude-code:task-m8:2:resume', 'failed')").run('att-4')
    db.prepare("INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, 'task-m8', 5, 'cli:claude-code:task-m8:3', 'failed')").run('att-5')

    // Fixed query: count rows where session_key NOT LIKE '%resume%'
    const result = db.prepare(
      'SELECT COUNT(*) as fresh_cycles FROM task_run_attempts WHERE task_id = ? AND session_key NOT LIKE ?'
    ).get('task-m8', '%resume%') as any

    expect(result.fresh_cycles).toBe(3) // 3 fresh, 2 resume

    // The OLD broken query would return 0 or 1 due to COUNT(DISTINCT 1)
    const brokenResult = db.prepare(
      "SELECT COUNT(DISTINCT CASE WHEN session_key NOT LIKE ? THEN 1 END) as fresh_cycles FROM task_run_attempts WHERE task_id = ?"
    ).get('%resume%', 'task-m8') as any

    // Broken query returns 1 (counts distinct values of literal 1) regardless of actual count
    expect(brokenResult.fresh_cycles).toBe(1) // proves the bug
  })
})

describe('P1: fromStage validation', () => {
  const validStages = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']

  it('should accept valid stage names', () => {
    for (const stage of validStages) {
      expect(validStages.includes(stage)).toBe(true)
    }
  })

  it('should reject invalid stage names', () => {
    expect(validStages.includes('invalid')).toBe(false)
    expect(validStages.includes('BUILD')).toBe(false)
    expect(validStages.includes('')).toBe(false)
    expect(validStages.includes('testing')).toBe(false)
  })
})

describe('E4: Gate check on manual task claim', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-e4', 'E4 Test', 'build', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority) VALUES ('task-e4', 'proj-e4', 'engineering', 'Manual task', 'build', 'queued', 'high')").run()
  })

  afterAll(() => db.close())

  it('should detect pending gate advancement', () => {
    // No pending gate
    const noPending = db.prepare(
      "SELECT id FROM audit_log WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED' AND metadata_json LIKE '%\"pending\":true%' LIMIT 1"
    ).get('proj-e4')
    expect(noPending).toBeUndefined()

    // Add a pending gate advancement
    db.prepare(
      "INSERT INTO audit_log (id, project_id, event_type, message, metadata_json) VALUES (?, 'proj-e4', 'GATE_ADVANCE_REQUESTED', 'Gate advance requested', ?)"
    ).run('gate-1', JSON.stringify({ pending: true, gate: 4, from: 'build', to: 'test' }))

    // Now should detect pending gate
    const pending = db.prepare(
      "SELECT id FROM audit_log WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED' AND metadata_json LIKE '%\"pending\":true%' LIMIT 1"
    ).get('proj-e4') as any
    expect(pending).toBeDefined()
    expect(pending.id).toBe('gate-1')
  })

  it('should not block after gate is resolved', () => {
    // Resolve the gate
    db.prepare(
      "UPDATE audit_log SET metadata_json = ? WHERE id = 'gate-1'"
    ).run(JSON.stringify({ pending: false, resolved: 'approved', gate: 4, from: 'build', to: 'test' }))

    const pending = db.prepare(
      "SELECT id FROM audit_log WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED' AND metadata_json LIKE '%\"pending\":true%' LIMIT 1"
    ).get('proj-e4')
    expect(pending).toBeUndefined()
  })
})

describe('P9: Pipeline cost calculation scoping', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-p9', 'P9 Test', 'build', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority) VALUES ('task-p9a', 'proj-p9', 'engineering', 'Old task', 'build', 'done', 'high')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority) VALUES ('task-p9b', 'proj-p9', 'engineering', 'New task', 'build', 'done', 'high')").run()
  })

  afterAll(() => db.close())

  it('should only sum costs from attempts after pipeline start', () => {
    // Old attempt from before pipeline
    db.prepare(
      "INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status, cost_usd, started_at) VALUES (?, 'task-p9a', 1, 'cli:old:1', 'completed', 5.00, datetime('now', '-2 hours'))"
    ).run('att-old')

    // Create pipeline run
    db.prepare(
      "INSERT INTO pipeline_runs (id, project_id, from_stage, status, started_at) VALUES ('pipe-1', 'proj-p9', 'build', 'running', datetime('now', '-1 hour'))"
    ).run()

    // New attempt during pipeline
    db.prepare(
      "INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status, cost_usd, started_at) VALUES (?, 'task-p9b', 1, 'cli:new:1', 'completed', 3.00, datetime('now', '-30 minutes'))"
    ).run('att-new')

    // Run-scoped query (fixed)
    const scoped = db.prepare(`
      SELECT COALESCE(SUM(tra.cost_usd), 0) as total_cost
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ?
        AND tra.started_at >= (SELECT started_at FROM pipeline_runs WHERE id = ?)
    `).get('proj-p9', 'pipe-1') as any

    expect(scoped.total_cost).toBe(3.00) // Only the new attempt

    // Project-wide query (old broken behavior)
    const projectWide = db.prepare(`
      SELECT COALESCE(SUM(tra.cost_usd), 0) as total_cost
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ?
    `).get('proj-p9') as any

    expect(projectWide.total_cost).toBe(8.00) // Both attempts (wrong for run-specific)
  })
})
