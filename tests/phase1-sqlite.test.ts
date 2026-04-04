import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { existsSync, mkdirSync, rmSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'

// Test the sqlite module and migrations directly
const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

describe('Phase 1: SQLite migrations', () => {
  it('migrations directory exists', () => {
    expect(existsSync(MIGRATIONS_DIR)).toBe(true)
  })

  it('has 18 migration files', () => {
    const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
    expect(files).toHaveLength(35)
    expect(files[0]).toBe('001_projects.sql')
    expect(files[1]).toBe('002_ideas.sql')
    expect(files[2]).toBe('003_briefs.sql')
    expect(files[3]).toBe('004_departments.sql')
    expect(files[4]).toBe('005_tasks.sql')
  })

  it('all migrations are valid SQL (no syntax errors in structure)', () => {
    const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
    for (const file of files) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
      // Basic structural checks
      expect(sql.length).toBeGreaterThan(50)
      expect(sql.includes('CREATE TABLE') || sql.includes('ALTER TABLE') || sql.includes('CREATE UNIQUE INDEX')).toBe(true)
      // No unclosed parentheses (basic check)
      const opens = (sql.match(/\(/g) || []).length
      const closes = (sql.match(/\)/g) || []).length
      expect(opens).toBe(closes)
    }
  })

  it('projects migration has required columns', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '001_projects.sql'), 'utf8')
    expect(sql).toContain('id TEXT PRIMARY KEY')
    expect(sql).toContain('name TEXT NOT NULL')
    expect(sql).toContain('stage TEXT NOT NULL')
    expect(sql).toContain('status TEXT NOT NULL')
    expect(sql).toContain('token_budget')
    expect(sql).toContain('token_spent')
  })

  it('ideas migration has required tables', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '002_ideas.sql'), 'utf8')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS ideas')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS idea_messages')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS canvas_items')
  })

  it('canvas_items has section and sort_order', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '002_ideas.sql'), 'utf8')
    expect(sql).toContain('section TEXT NOT NULL')
    expect(sql).toContain('sort_order INTEGER')
    expect(sql).toContain('source_message_id')
    expect(sql).toContain('priority TEXT')
    expect(sql).toContain('severity TEXT')
    expect(sql).toContain('blocking INTEGER')
  })

  it('canvas_items has indexes for performance', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '002_ideas.sql'), 'utf8')
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_canvas_items_idea')
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_idea_messages_idea')
  })

  it('briefs migration links to ideas and projects', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '003_briefs.sql'), 'utf8')
    expect(sql).toContain('idea_id TEXT NOT NULL')
    expect(sql).toContain('project_id TEXT')
    expect(sql).toContain('version INTEGER')
    expect(sql).toContain('content_json TEXT NOT NULL')
    expect(sql).toContain('FOREIGN KEY (idea_id)')
  })

  it('departments migration seeds 6 default departments', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '004_departments.sql'), 'utf8')
    expect(sql).toContain("'product'")
    expect(sql).toContain("'design'")
    expect(sql).toContain("'engineering'")
    expect(sql).toContain("'qa'")
    expect(sql).toContain("'ops'")
    expect(sql).toContain("'marketing'")
    expect(sql).toContain('INSERT OR IGNORE')
  })

  it('departments has playbook_json column', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '004_departments.sql'), 'utf8')
    expect(sql).toContain('playbook_json TEXT')
    expect(sql).toContain('model_primary TEXT')
    expect(sql).toContain('model_secondary TEXT')
  })

  it('tasks migration has required columns and indexes', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '005_tasks.sql'), 'utf8')
    expect(sql).toContain('project_id TEXT NOT NULL')
    expect(sql).toContain('department_id TEXT')
    expect(sql).toContain('status TEXT NOT NULL')
    expect(sql).toContain('token_estimate INTEGER')
    expect(sql).toContain('token_actual INTEGER')
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_tasks_project')
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_tasks_status')
  })

  it('tasks migration includes audit_log table', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '005_tasks.sql'), 'utf8')
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS audit_log')
    expect(sql).toContain('event_type TEXT NOT NULL')
    expect(sql).toContain('entity_type TEXT')
    expect(sql).toContain('metadata_json TEXT')
  })

  it('idea_messages has role constraint', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '002_ideas.sql'), 'utf8')
    expect(sql).toContain("CHECK (role IN ('user', 'assistant'))")
  })
})

describe('Phase 1: SQLite module', () => {
  it('sqlite.js exists and exports expected functions', () => {
    const sqlite = readFileSync(join(ROOT, 'server', 'db', 'sqlite.js'), 'utf8')
    expect(sqlite).toContain('export function openDb')
    expect(sqlite).toContain('export function runMigrations')
    expect(sqlite).toContain('export function initDb')
    expect(sqlite).toContain('export function getDb')
    expect(sqlite).toContain('export function closeDb')
    expect(sqlite).toContain("pragma('journal_mode = WAL')")
    expect(sqlite).toContain("pragma('foreign_keys = ON')")
  })
})

describe('Phase 1: Server DB integration', () => {
  it('server/index.js imports and initialises DB', () => {
    const server = readFileSync(join(ROOT, 'server', 'index.js'), 'utf8')
    const config = readFileSync(join(ROOT, 'server', 'config.js'), 'utf8')
    expect(server).toContain("import { initDb, closeDb }")
    expect(config).toContain('project-studio.db')
    expect(server).toContain('initDb(DB_PATH, MIGRATIONS_DIR)')
  })

  it('server/index.js has clean shutdown handlers', () => {
    const server = readFileSync(join(ROOT, 'server', 'index.js'), 'utf8')
    expect(server).toContain("process.on('SIGTERM'")
    expect(server).toContain("process.on('SIGINT'")
    expect(server).toContain('closeDb()')
  })
})
