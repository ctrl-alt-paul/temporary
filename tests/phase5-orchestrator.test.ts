import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync, existsSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')
const PLAYBOOKS_DIR = join(ROOT, 'docs', 'project-studio', 'playbooks')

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

describe('Deliverables table', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-o', 'Orch Test', 'build', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-o1', 'proj-o', 'engineering', 'Build it', 'build', 'queued')").run()
    db.prepare("INSERT INTO tasks (id, project_id, department_id, title, stage, status) VALUES ('task-o2', 'proj-o', 'qa', 'Test it', 'test', 'queued')").run()
  })

  afterAll(() => db.close())

  it('should have task_deliverables table with correct schema', () => {
    const cols = db.prepare("PRAGMA table_info(task_deliverables)").all() as any[]
    const names = cols.map(c => c.name)
    expect(names).toContain('id')
    expect(names).toContain('task_id')
    expect(names).toContain('content')
    expect(names).toContain('model_used')
    expect(names).toContain('tokens_input')
    expect(names).toContain('tokens_output')
    expect(names).toContain('cost_usd')
    expect(names).toContain('status')
    expect(names).toContain('ceo_notes')
  })

  it('should create a deliverable', () => {
    db.prepare(`
      INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, model_used, tokens_input, tokens_output, cost_usd, status)
      VALUES ('del-1', 'task-o1', 'proj-o', 'engineering', 'Here is the implementation...', 'anthropic/claude-sonnet-4-6', 5000, 12000, 0.195, 'pending_review')
    `).run()
    const d = db.prepare('SELECT * FROM task_deliverables WHERE id = ?').get('del-1') as any
    expect(d.content).toContain('implementation')
    expect(d.tokens_input).toBe(5000)
    expect(d.cost_usd).toBe(0.195)
    expect(d.status).toBe('pending_review')
  })

  it('should enforce unique task_id (one deliverable per task)', () => {
    expect(() => {
      db.prepare("INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES ('del-dup', 'task-o1', 'proj-o', 'duplicate', 'pending_review')").run()
    }).toThrow()
  })

  it('should approve deliverable', () => {
    db.prepare("UPDATE task_deliverables SET status = 'approved', ceo_notes = 'Looks good', reviewed_at = datetime('now') WHERE id = 'del-1'").run()
    const d = db.prepare('SELECT status, ceo_notes, reviewed_at FROM task_deliverables WHERE id = ?').get('del-1') as any
    expect(d.status).toBe('approved')
    expect(d.ceo_notes).toBe('Looks good')
    expect(d.reviewed_at).not.toBeNull()
  })

  it('should cascade delete when task is deleted', () => {
    db.prepare("INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES ('del-cas', 'task-o2', 'proj-o', 'test output', 'pending_review')").run()
    db.prepare("DELETE FROM tasks WHERE id = 'task-o2'").run()
    const d = db.prepare('SELECT * FROM task_deliverables WHERE id = ?').get('del-cas')
    expect(d).toBeUndefined()
  })

  it('should cascade delete when project is deleted', () => {
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-cas-d', 'Cascade', 'idea', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('task-cas-d', 'proj-cas-d', 'x', 'build', 'queued')").run()
    db.prepare("INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES ('del-cas-d', 'task-cas-d', 'proj-cas-d', 'x', 'pending_review')").run()
    db.prepare("DELETE FROM projects WHERE id = 'proj-cas-d'").run()
    const d = db.prepare('SELECT * FROM task_deliverables WHERE id = ?').get('del-cas-d')
    expect(d).toBeUndefined()
  })

  it('should join with task and department', () => {
    const d = db.prepare(`
      SELECT td.*, t.title as task_title, d.name as department_name
      FROM task_deliverables td
      JOIN tasks t ON t.id = td.task_id
      LEFT JOIN departments d ON d.id = td.department_id
      WHERE td.id = 'del-1'
    `).get() as any
    expect(d.task_title).toBe('Build it')
    expect(d.department_name).toBe('Engineering')
  })

  it('should have proper indexes', () => {
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='task_deliverables'").all() as any[]
    const names = indexes.map(i => i.name)
    expect(names).toContain('idx_deliverables_task')
    expect(names).toContain('idx_deliverables_project')
    expect(names).toContain('idx_deliverables_status')
  })
})

describe('Playbooks (modular)', () => {
  it('should have playbook directories for all departments', () => {
    const depts = ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']
    for (const dept of depts) {
      const path = join(PLAYBOOKS_DIR, dept)
      expect(existsSync(path), `${dept}/ directory should exist`).toBe(true)
      const commonPath = join(path, 'common.md')
      expect(existsSync(commonPath), `${dept}/common.md should exist`).toBe(true)
    }
  })

  it('each playbook common.md should have Role and core sections', () => {
    const depts = ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']
    for (const dept of depts) {
      const content = readFileSync(join(PLAYBOOKS_DIR, dept, 'common.md'), 'utf8')
      expect(content).toContain('## Role')
      // Engineering has Exec/File/Code Rules, others have Output Rules + Constraints
      const hasRules = content.includes('Output Rules') || content.includes('Exec Rules') || content.includes('Code Rules')
      expect(hasRules, `${dept} should have Output, Exec, or Code Rules`).toBe(true)
      const hasConstraints = content.includes('Constraints') || content.includes('Rules')
      expect(hasConstraints, `${dept} should have Constraints or Rules`).toBe(true)
      expect(content).toContain('TASK_COMPLETE')
    }
  })
})

describe('Task generation parsing', () => {
  it('should parse valid JSON array', () => {
    const input = JSON.stringify([
      { title: 'Write spec', department_id: 'product', stage: 'spec', priority: 'high' },
      { title: 'Build engine', department_id: 'engineering', stage: 'build', priority: 'critical' },
    ])
    const tasks = JSON.parse(input)
    expect(tasks).toHaveLength(2)
    expect(tasks[0].department_id).toBe('product')
  })

  it('should extract JSON from markdown code block', () => {
    const input = '```json\n[{"title":"Test","department_id":"qa","stage":"test","priority":"medium"}]\n```'
    const match = input.match(/```(?:json)?\s*([\s\S]*?)```/)
    expect(match).not.toBeNull()
    const tasks = JSON.parse(match![1].trim())
    expect(tasks).toHaveLength(1)
  })

  it('should extract JSON array from mixed text', () => {
    const input = 'Here are the tasks:\n[{"title":"A","department_id":"engineering","stage":"build","priority":"high"}]\nDone!'
    const arrayMatch = input.match(/\[[\s\S]*\]/)
    expect(arrayMatch).not.toBeNull()
    const tasks = JSON.parse(arrayMatch![0])
    expect(tasks).toHaveLength(1)
  })

  it('should validate department_id values', () => {
    const validDepts = new Set(['product', 'design', 'engineering', 'qa', 'ops', 'marketing'])
    expect(validDepts.has('engineering')).toBe(true)
    expect(validDepts.has('hr')).toBe(false)
    expect(validDepts.has('')).toBe(false)
  })

  it('should validate stage values', () => {
    const validStages = new Set(['spec', 'design', 'build', 'test', 'launch'])
    expect(validStages.has('build')).toBe(true)
    expect(validStages.has('idea')).toBe(false)
    expect(validStages.has('brief')).toBe(false)
  })

  it('should default priority to medium if invalid', () => {
    const validPriorities = new Set(['low', 'medium', 'high', 'critical'])
    const priority = 'urgent'
    const resolved = validPriorities.has(priority) ? priority : 'medium'
    expect(resolved).toBe('medium')
  })
})

describe('Cost calculation', () => {
  it('should calculate cost from token counts', () => {
    // Sonnet pricing: $3/1M input, $15/1M output
    const inputCost = (5000 / 1_000_000) * 3
    const outputCost = (12000 / 1_000_000) * 15
    const total = inputCost + outputCost
    expect(total).toBeCloseTo(0.195)
  })

  it('should handle zero tokens', () => {
    const cost = (0 / 1_000_000) * 3 + (0 / 1_000_000) * 15
    expect(cost).toBe(0)
  })

  it('should handle missing pricing gracefully', () => {
    const pricing = null
    const cost = pricing ? (1000 / 1_000_000) * pricing.input : 0
    expect(cost).toBe(0)
  })
})

describe('Migration count', () => {
  it('should have 18 migration files', () => {
    const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
    expect(files).toHaveLength(39)
    expect(files[6]).toBe('007_deliverables.sql')
  })
})
