/**
 * Tests for CLI task improvements:
 * - status_reason column
 * - task ordering enforcement
 * - attempt history API
 */
import { describe, it, expect, beforeAll } from 'vitest'
import Database from 'better-sqlite3'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(import.meta.dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

function setupDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.exec(`CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`)
  const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    db.exec(sql)
    db.prepare('INSERT INTO migrations (id) VALUES (?)').run(file)
  }
  return db
}

describe('CLI task improvements', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupDb()

    db.prepare(`INSERT INTO projects (id, name, stage, status, build_engine) VALUES (?, ?, ?, ?, ?)`)
      .run('proj-1', 'Test Project', 'build', 'active', 'claude-code')

    // Create ordered tasks in build stage
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('task-1', 'proj-1', 'engineering', 'Scaffolding', 'build', 'done', 'scaffolding', 0)
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('task-2', 'proj-1', 'engineering', 'Core feature', 'build', 'queued', 'feature', 1)
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('task-3', 'proj-1', 'engineering', 'Integration', 'build', 'queued', 'feature', 2)
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('task-blocked', 'proj-1', 'engineering', 'Blocked task', 'build', 'blocked', 'feature', 3)
  })

  // ── status_reason column ──

  it('tasks table has status_reason column', () => {
    const cols = db.prepare("PRAGMA table_info(tasks)").all()
    const colNames = cols.map((c: any) => c.name)
    expect(colNames).toContain('status_reason')
  })

  it('can set and read status_reason', () => {
    db.prepare("UPDATE tasks SET status_reason = ? WHERE id = ?").run('Engine not available', 'task-blocked')
    const task = db.prepare("SELECT status_reason FROM tasks WHERE id = ?").get('task-blocked') as any
    expect(task.status_reason).toBe('Engine not available')
  })

  it('status_reason is null by default', () => {
    const task = db.prepare("SELECT status_reason FROM tasks WHERE id = ?").get('task-1') as any
    expect(task.status_reason).toBeNull()
  })

  // ── Task ordering ──

  it('preceding done task allows next task to run', () => {
    const preceding = db.prepare(`
      SELECT t.id, t.title, t.status FROM tasks t
      WHERE t.project_id = ? AND t.stage = ? AND t.sort_order < (
        SELECT sort_order FROM tasks WHERE id = ?
      ) AND t.status NOT IN ('done', 'skipped')
      ORDER BY t.sort_order LIMIT 1
    `).get('proj-1', 'build', 'task-2')
    expect(preceding).toBeUndefined() // task-1 is done, so no blocker
  })

  it('preceding queued task blocks later task', () => {
    const preceding = db.prepare(`
      SELECT t.id, t.title, t.status FROM tasks t
      WHERE t.project_id = ? AND t.stage = ? AND t.sort_order < (
        SELECT sort_order FROM tasks WHERE id = ?
      ) AND t.status NOT IN ('done', 'skipped')
      ORDER BY t.sort_order LIMIT 1
    `).get('proj-1', 'build', 'task-3') as any
    expect(preceding).toBeDefined()
    expect(preceding.title).toBe('Core feature')
    expect(preceding.status).toBe('queued')
  })

  it('first task in stage has no preceding blocker', () => {
    const preceding = db.prepare(`
      SELECT t.id FROM tasks t
      WHERE t.project_id = ? AND t.stage = ? AND t.sort_order < (
        SELECT sort_order FROM tasks WHERE id = ?
      ) AND t.status NOT IN ('done', 'skipped')
      ORDER BY t.sort_order LIMIT 1
    `).get('proj-1', 'build', 'task-1')
    expect(preceding).toBeUndefined()
  })

  it('skipped task does not block next task', () => {
    // Mark task-2 as skipped
    db.prepare("UPDATE tasks SET status = 'skipped' WHERE id = ?").run('task-2')
    const preceding = db.prepare(`
      SELECT t.id FROM tasks t
      WHERE t.project_id = ? AND t.stage = ? AND t.sort_order < (
        SELECT sort_order FROM tasks WHERE id = ?
      ) AND t.status NOT IN ('done', 'skipped')
      ORDER BY t.sort_order LIMIT 1
    `).get('proj-1', 'build', 'task-3')
    expect(preceding).toBeUndefined()
    // Reset
    db.prepare("UPDATE tasks SET status = 'queued' WHERE id = ?").run('task-2')
  })

  // ── Attempt history ──

  it('can store and retrieve multiple attempts with transcript_summary', () => {
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status, tokens_input, tokens_output, cost_usd, transcript_summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('att-1', 'task-2', 1, 'cli:claude-code:task-2:1', 'completed', 1000, 500, 0.05, '[]')
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status, tokens_input, tokens_output, cost_usd, transcript_summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('att-2', 'task-2', 2, 'cli:claude-code:task-2:2', 'completed', 800, 300, 0.03, '[{"type":"result"}]')

    const attempts = db.prepare(`
      SELECT id, attempt, session_key, tokens_input, tokens_output, cost_usd, status, transcript_summary
      FROM task_run_attempts WHERE task_id = ? ORDER BY attempt
    `).all('task-2') as any[]

    expect(attempts).toHaveLength(2)
    expect(attempts[0].attempt).toBe(1)
    expect(attempts[1].attempt).toBe(2)
    expect(attempts[0].cost_usd).toBe(0.05)
    expect(attempts[1].transcript_summary).toBe('[{"type":"result"}]')
  })

  // ── Deliverable preserved on validation failure ──

  it('deliverable can have rejected status with validation_json', () => {
    db.prepare(`INSERT INTO task_deliverables (id, task_id, project_id, content, status, validation_json) VALUES (?, ?, ?, ?, ?, ?)`)
      .run('del-1', 'task-blocked', 'proj-1', 'partial work', 'rejected', '{"checks":[{"name":"test","passed":false}]}')

    const del = db.prepare("SELECT * FROM task_deliverables WHERE task_id = ?").get('task-blocked') as any
    expect(del.status).toBe('rejected')
    expect(del.validation_json).toContain('passed')
    const val = JSON.parse(del.validation_json)
    expect(val.checks[0].passed).toBe(false)
  })
})
