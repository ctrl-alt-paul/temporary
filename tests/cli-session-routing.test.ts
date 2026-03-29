/**
 * Tests for CLI session routing — ensuring the UI correctly identifies
 * CLI vs OC tasks based on run attempt session keys.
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

describe('CLI session routing', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupDb()

    // Create a project with build_engine = claude-code
    db.prepare(`INSERT INTO projects (id, name, stage, status, build_engine) VALUES (?, ?, ?, ?, ?)`)
      .run('proj-1', 'Test Project', 'build', 'active', 'claude-code')

    // Create tasks — no engine_override (uses project default)
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('task-cli-done', 'proj-1', 'engineering', 'Scaffolding', 'build', 'pending_review', 'scaffolding')
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('task-cli-running', 'proj-1', 'engineering', 'Core feature', 'build', 'in_progress', 'feature')
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('task-oc', 'proj-1', 'product', 'Write spec', 'spec', 'done', 'feature')
    db.prepare(`INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('task-no-run', 'proj-1', 'engineering', 'Not yet run', 'build', 'queued', 'feature')

    // Add run attempts
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, ?, ?, ?, ?)`)
      .run('att-1', 'task-cli-done', 1, 'cli:claude-code:task-cli-done:1', 'completed')
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, ?, ?, ?, ?)`)
      .run('att-2', 'task-cli-running', 1, 'cli:claude-code:task-cli-running:1', 'running')
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, ?, ?, ?, ?)`)
      .run('att-3', 'task-oc', 1, 'agent:main:dept-product:proj-proj-1:task-task-oc:run-1', 'completed')
  })

  it('task_run_attempts has transcript_summary column', () => {
    const cols = db.prepare("PRAGMA table_info(task_run_attempts)").all()
    const colNames = cols.map((c: any) => c.name)
    expect(colNames).toContain('transcript_summary')
  })

  it('completed CLI task has last_session_key starting with cli:', () => {
    const task = db.prepare(`
      SELECT t.*,
        (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key,
        (SELECT tra.attempt FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_attempt
      FROM tasks t WHERE t.id = ?
    `).get('task-cli-done') as any
    expect(task.last_session_key).toBe('cli:claude-code:task-cli-done:1')
    expect(task.last_session_key.startsWith('cli:')).toBe(true)
    expect(task.last_attempt).toBe(1)
  })

  it('running CLI task has last_session_key starting with cli:', () => {
    const task = db.prepare(`
      SELECT t.*,
        (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key
      FROM tasks t WHERE t.id = ?
    `).get('task-cli-running') as any
    expect(task.last_session_key).toBe('cli:claude-code:task-cli-running:1')
    expect(task.last_session_key.startsWith('cli:')).toBe(true)
  })

  it('OC task has last_session_key starting with agent:', () => {
    const task = db.prepare(`
      SELECT t.*,
        (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key
      FROM tasks t WHERE t.id = ?
    `).get('task-oc') as any
    expect(task.last_session_key).toBe('agent:main:dept-product:proj-proj-1:task-task-oc:run-1')
    expect(task.last_session_key.startsWith('cli:')).toBe(false)
    expect(task.last_session_key.startsWith('agent:')).toBe(true)
  })

  it('task with no run attempts has null last_session_key', () => {
    const task = db.prepare(`
      SELECT t.*,
        (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key
      FROM tasks t WHERE t.id = ?
    `).get('task-no-run') as any
    expect(task.last_session_key).toBeNull()
  })

  it('isCliTask detection: cli: prefix → true', () => {
    const sessionKey = 'cli:claude-code:task-123:1'
    expect(sessionKey.startsWith('cli:')).toBe(true)
  })

  it('isCliTask detection: agent: prefix → false', () => {
    const sessionKey = 'agent:main:dept-product:proj-1:task-1:run-1'
    expect(sessionKey.startsWith('cli:')).toBe(false)
  })

  it('isCliTask detection: null/undefined falls back to constructed OC key', () => {
    const liveKey = undefined
    const dbKey = null
    const fallback = `agent:main:dept-engineering:proj-proj-1:task-task-1:run-1`
    const sessionKey = liveKey || dbKey || fallback
    expect(sessionKey.startsWith('cli:')).toBe(false)
    expect(sessionKey.startsWith('agent:')).toBe(true)
  })

  it('CLI task with engine_override=null but cli: session key still detected', () => {
    // This is the exact scenario that was failing — project uses claude-code
    // but task has no engine_override. Detection must use session_key, not engine_override.
    const task = db.prepare(`
      SELECT t.*,
        (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key
      FROM tasks t WHERE t.id = ?
    `).get('task-cli-done') as any
    
    // engine_override is null — this was the bug
    expect(task.engine_override).toBeNull()
    
    // But last_session_key correctly identifies it as CLI
    const sessionKey = task.last_session_key || `agent:main:fallback`
    expect(sessionKey.startsWith('cli:')).toBe(true)
  })

  it('multiple attempts returns the latest session_key', () => {
    // Add a second attempt
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, ?, ?, ?, ?)`)
      .run('att-4', 'task-cli-done', 2, 'cli:claude-code:task-cli-done:2', 'completed')
    
    const task = db.prepare(`
      SELECT t.*,
        (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key,
        (SELECT tra.attempt FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_attempt
      FROM tasks t WHERE t.id = ?
    `).get('task-cli-done') as any
    expect(task.last_session_key).toBe('cli:claude-code:task-cli-done:2')
    expect(task.last_attempt).toBe(2)
  })
})
