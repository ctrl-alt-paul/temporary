import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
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

describe('Phase 5a: Tasks', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    // Create a test project
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-t', 'Test Project', 'build', 'active')").run()
  })

  afterAll(() => db.close())

  it('should create a task', () => {
    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority)
      VALUES ('task-1', 'proj-t', 'engineering', 'Build login page', 'build', 'queued', 'high')
    `).run()
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get('task-1') as any
    expect(task.title).toBe('Build login page')
    expect(task.status).toBe('queued')
    expect(task.priority).toBe('high')
  })

  it('should enforce foreign key to project', () => {
    expect(() => {
      db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('bad', 'nonexistent', 'x', 'build', 'queued')").run()
    }).toThrow()
  })

  it('should allow null department_id', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('task-nodept', 'proj-t', 'Unassigned', 'build', 'queued')").run()
    const task = db.prepare('SELECT department_id FROM tasks WHERE id = ?').get('task-nodept') as any
    expect(task.department_id).toBeNull()
  })

  it('should query tasks by project', () => {
    const tasks = db.prepare('SELECT * FROM tasks WHERE project_id = ?').all('proj-t') as any[]
    expect(tasks.length).toBeGreaterThanOrEqual(2)
  })

  it('should query tasks by status', () => {
    const queued = db.prepare("SELECT * FROM tasks WHERE project_id = ? AND status = 'queued'").all('proj-t') as any[]
    expect(queued.length).toBeGreaterThanOrEqual(1)
  })

  it('should update task status', () => {
    db.prepare("UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = 'task-1'").run()
    const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get('task-1') as any
    expect(task.status).toBe('in_progress')
  })

  it('should set completed_at when done', () => {
    db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now') WHERE id = 'task-1'").run()
    const task = db.prepare('SELECT status, completed_at FROM tasks WHERE id = ?').get('task-1') as any
    expect(task.status).toBe('done')
    expect(task.completed_at).not.toBeNull()
  })

  it('should delete only queued tasks', () => {
    // task-nodept is queued — can delete
    db.prepare("DELETE FROM tasks WHERE id = 'task-nodept' AND status = 'queued'").run()
    const deleted = db.prepare('SELECT * FROM tasks WHERE id = ?').get('task-nodept')
    expect(deleted).toBeUndefined()
  })

  it('should track token usage', () => {
    db.prepare("UPDATE tasks SET token_estimate = 5000, token_actual = 4200, model_used = 'claude-sonnet' WHERE id = 'task-1'").run()
    const task = db.prepare('SELECT token_estimate, token_actual, model_used FROM tasks WHERE id = ?').get('task-1') as any
    expect(task.token_estimate).toBe(5000)
    expect(task.token_actual).toBe(4200)
    expect(task.model_used).toBe('claude-sonnet')
  })

  it('should join with department name', () => {
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-join', 'proj-t', 'engineering', 'Join test', 'build', 'queued')").run()
    const task = db.prepare(`
      SELECT t.*, d.name as department_name FROM tasks t
      LEFT JOIN departments d ON d.id = t.department_id
      WHERE t.id = 'task-join'
    `).get() as any
    expect(task.department_name).toBe('Engineering')
  })

  it('should cascade delete tasks when project is deleted', () => {
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-cascade', 'Cascade Test', 'idea', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('task-cascade', 'proj-cascade', 'Will cascade', 'idea', 'queued')").run()
    db.prepare("DELETE FROM projects WHERE id = 'proj-cascade'").run()
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get('task-cascade')
    expect(task).toBeUndefined()
  })
})

describe('Phase 5a: Gates (audit_log based)', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-g', 'Gate Project', 'build', 'active')").run()
  })

  afterAll(() => db.close())

  it('should log gate advance request', () => {
    const id = 'gate-req-1'
    db.prepare(`
      INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json)
      VALUES (?, 'GATE_ADVANCE_REQUESTED', 'project', ?, ?, 'Stage advance requested: build → test', ?)
    `).run(id, 'proj-g', 'proj-g', JSON.stringify({
      pending: true, gateId: 'g1', fromStage: 'build', toStage: 'test', gateName: 'Implementation Review', gateNumber: 4,
    }))

    const row = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(id) as any
    expect(row.event_type).toBe('GATE_ADVANCE_REQUESTED')
    const meta = JSON.parse(row.metadata_json)
    expect(meta.pending).toBe(true)
    expect(meta.fromStage).toBe('build')
    expect(meta.toStage).toBe('test')
  })

  it('should find pending gates', () => {
    const pending = db.prepare(`
      SELECT * FROM audit_log
      WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED'
      AND metadata_json LIKE '%"pending":true%'
    `).all('proj-g') as any[]
    expect(pending.length).toBe(1)
  })

  it('should resolve gate as approved', () => {
    const row = db.prepare(`
      SELECT id, metadata_json FROM audit_log
      WHERE project_id = 'proj-g' AND event_type = 'GATE_ADVANCE_REQUESTED'
      AND metadata_json LIKE '%"pending":true%'
      LIMIT 1
    `).get() as any

    const meta = JSON.parse(row.metadata_json)
    meta.pending = false
    meta.resolved = 'approved'
    meta.resolvedAt = new Date().toISOString()
    db.prepare('UPDATE audit_log SET metadata_json = ? WHERE id = ?').run(JSON.stringify(meta), row.id)

    // Advance project
    db.prepare("UPDATE projects SET stage = 'test' WHERE id = 'proj-g'").run()

    const project = db.prepare('SELECT stage FROM projects WHERE id = ?').get('proj-g') as any
    expect(project.stage).toBe('test')

    // No more pending
    const pending = db.prepare(`
      SELECT * FROM audit_log
      WHERE project_id = 'proj-g' AND event_type = 'GATE_ADVANCE_REQUESTED'
      AND metadata_json LIKE '%"pending":true%'
    `).all()
    expect(pending.length).toBe(0)
  })

  it('should log gate rejection with reason', () => {
    // Create new pending gate
    db.prepare(`
      INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json)
      VALUES ('gate-req-2', 'GATE_ADVANCE_REQUESTED', 'project', 'proj-g', 'proj-g', 'Stage advance: test → launch', ?)
    `).run(JSON.stringify({ pending: true, gateId: 'g2', fromStage: 'test', toStage: 'launch' }))

    // Reject it
    const row = db.prepare("SELECT id, metadata_json FROM audit_log WHERE id = 'gate-req-2'").get() as any
    const meta = JSON.parse(row.metadata_json)
    meta.pending = false
    meta.resolved = 'rejected'
    meta.rejectionReason = 'Tests not comprehensive enough'
    db.prepare('UPDATE audit_log SET metadata_json = ? WHERE id = ?').run(JSON.stringify(meta), row.id)

    db.prepare(`
      INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json)
      VALUES ('gate-rej-2', 'GATE_REJECTED', 'project', 'proj-g', 'proj-g', 'Rejected: Tests not comprehensive', ?)
    `).run(JSON.stringify({ reason: 'Tests not comprehensive enough', fromStage: 'test', toStage: 'launch' }))

    const rejLog = db.prepare("SELECT * FROM audit_log WHERE id = 'gate-rej-2'").get() as any
    expect(rejLog.event_type).toBe('GATE_REJECTED')
    const rejMeta = JSON.parse(rejLog.metadata_json)
    expect(rejMeta.reason).toBe('Tests not comprehensive enough')
  })

  it('should query gate history for a project', () => {
    const history = db.prepare(`
      SELECT * FROM audit_log
      WHERE project_id = 'proj-g'
      AND event_type IN ('GATE_ADVANCE_REQUESTED', 'GATE_APPROVED', 'GATE_REJECTED')
      ORDER BY created_at ASC
    `).all()
    expect(history.length).toBeGreaterThanOrEqual(2)
  })

  it('should index audit_log by project and type', () => {
    // These indexes exist from migrations
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='audit_log'").all() as any[]
    const names = indexes.map((i: any) => i.name)
    expect(names).toContain('idx_audit_project')
    expect(names).toContain('idx_audit_type')
  })
})
