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

describe('Phase 4: Department operations', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
  })

  afterAll(() => {
    db.close()
  })

  it('should have 6 departments seeded', () => {
    const depts = db.prepare('SELECT * FROM departments ORDER BY sort_order').all()
    expect(depts).toHaveLength(6)
    expect(depts.map((d: any) => d.id)).toEqual([
      'product', 'design', 'engineering', 'qa', 'ops', 'marketing'
    ])
  })

  it('should have product and engineering active by default', () => {
    const active = db.prepare('SELECT id FROM departments WHERE is_active = 1 ORDER BY sort_order').all()
    expect(active.map((d: any) => d.id)).toEqual(['product', 'engineering'])
  })

  it('should update department config', () => {
    db.prepare(
      "UPDATE departments SET model_primary = ?, token_budget = ?, updated_at = datetime('now') WHERE id = ?"
    ).run('claude-sonnet-4-6', 50000, 'product')

    const dept = db.prepare('SELECT * FROM departments WHERE id = ?').get('product') as any
    expect(dept.model_primary).toBe('claude-sonnet-4-6')
    expect(dept.token_budget).toBe(50000)
  })

  it('should activate/deactivate departments', () => {
    db.prepare("UPDATE departments SET is_active = 1, updated_at = datetime('now') WHERE id = ?").run('design')
    const dept = db.prepare('SELECT is_active FROM departments WHERE id = ?').get('design') as any
    expect(dept.is_active).toBe(1)

    db.prepare("UPDATE departments SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run('design')
    const dept2 = db.prepare('SELECT is_active FROM departments WHERE id = ?').get('design') as any
    expect(dept2.is_active).toBe(0)
  })

  it('should store and retrieve playbook JSON', () => {
    const playbook = { steps: ['gather requirements', 'write spec'], guidelines: 'Be thorough' }
    db.prepare(
      "UPDATE departments SET playbook_json = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(JSON.stringify(playbook), 'product')

    const dept = db.prepare('SELECT playbook_json FROM departments WHERE id = ?').get('product') as any
    expect(JSON.parse(dept.playbook_json)).toEqual(playbook)
  })

  it('should handle null playbook gracefully', () => {
    const dept = db.prepare('SELECT playbook_json FROM departments WHERE id = ?').get('engineering') as any
    expect(dept.playbook_json).toBeNull()
  })

  it('should link tasks to departments', () => {
    // Create a project first
    db.prepare(
      "INSERT INTO projects (id, name, stage, status) VALUES ('proj-1', 'Test Project', 'build', 'active')"
    ).run()

    // Create tasks for different departments
    db.prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-1', 'proj-1', 'engineering', 'Build feature', 'build', 'done')"
    ).run()
    db.prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status, token_actual) VALUES ('task-2', 'proj-1', 'engineering', 'Write tests', 'build', 'in_progress', 1200)"
    ).run()
    db.prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-3', 'proj-1', 'product', 'Write spec', 'spec', 'done')"
    ).run()

    // Check engineering stats
    const engTasks = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
        COALESCE(SUM(token_actual), 0) as tokens_used
      FROM tasks WHERE department_id = ?
    `).get('engineering') as any

    expect(engTasks.total).toBe(2)
    expect(engTasks.completed).toBe(1)
    expect(engTasks.in_progress).toBe(1)
    expect(engTasks.tokens_used).toBe(1200)

    // Check active projects for engineering
    const activeProjects = db.prepare(`
      SELECT DISTINCT p.id, p.name
      FROM projects p
      JOIN tasks t ON t.project_id = p.id
      WHERE t.department_id = ? AND p.status = 'active'
    `).all('engineering') as any[]

    expect(activeProjects).toHaveLength(1)
    expect(activeProjects[0].name).toBe('Test Project')
  })

  it('should not return archived projects in active project stats', () => {
    db.prepare("UPDATE projects SET status = 'archived' WHERE id = 'proj-1'").run()

    const activeProjects = db.prepare(`
      SELECT DISTINCT p.id FROM projects p
      JOIN tasks t ON t.project_id = p.id
      WHERE t.department_id = 'engineering' AND p.status = 'active'
    `).all()

    expect(activeProjects).toHaveLength(0)
  })

  it('should enforce unique department names', () => {
    expect(() => {
      db.prepare(
        "INSERT INTO departments (id, name, role, sort_order) VALUES ('dup', 'Product', 'Duplicate', 99)"
      ).run()
    }).toThrow()
  })

  it('should cascade department deletion to task references (SET NULL)', () => {
    // Restore project to active
    db.prepare("UPDATE projects SET status = 'active' WHERE id = 'proj-1'").run()

    // Delete the engineering department
    db.prepare("DELETE FROM departments WHERE id = 'engineering'").run()

    // Tasks should still exist but with NULL department_id
    const task = db.prepare("SELECT department_id FROM tasks WHERE id = 'task-1'").get() as any
    expect(task.department_id).toBeNull()
  })
})
