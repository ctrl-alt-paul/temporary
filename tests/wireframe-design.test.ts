/**
 * Tests for wireframe design task feature:
 * - Playbook assembly for wireframe task type
 * - Wireframe validation (file existence, size checks)
 * - Task type acceptance in TASK_PLAN parser
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { readdirSync, readFileSync, mkdirSync, writeFileSync, rmSync, existsSync, statSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { randomUUID } from 'crypto'
import Database from 'better-sqlite3'

const ROOT = join(__dirname, '..')
const PLAYBOOKS_DIR = join(ROOT, 'docs', 'project-studio', 'playbooks')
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

// ─── Playbook assembly ────────────────────────────────────────────────────────

describe('wireframe playbook assembly', () => {
  it('wireframe.md playbook file exists', () => {
    const path = join(PLAYBOOKS_DIR, 'design', 'wireframe.md')
    expect(existsSync(path)).toBe(true)
  })

  it('wireframe playbook contains key instructions', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'design', 'wireframe.md'), 'utf8')
    expect(content).toContain('docs/design/wireframes/')
    expect(content).toContain('index.html')
    expect(content).toContain('styles.css')
    expect(content).toContain('here.now')
    expect(content).toContain('data-page')
    expect(content).toContain('TASK_COMPLETE')
    expect(content).toContain('300 lines per write')
    expect(content).toContain('500 lines per file')
  })

  it('assemblePlaybook loads wireframe module for wireframe task type', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('design', 'wireframe', 'static')
    expect(pb).toBeTruthy()
    expect(pb).toContain('Interactive Wireframe')
    expect(pb).toContain('docs/design/wireframes/')
    // Should NOT contain visual-system content
    expect(pb).not.toContain('Design Token System')
  })

  it('assemblePlaybook loads visual-system module for non-wireframe design tasks', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('design', 'feature', 'static')
    expect(pb).toBeTruthy()
    expect(pb).toContain('Visual System')
    // Should NOT contain wireframe content
    expect(pb).not.toContain('Interactive Wireframe')
  })

  it('design common playbook mentions both task types', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'design', 'common.md'), 'utf8')
    expect(content).toContain('Visual system')
    expect(content).toContain('Wireframe')
    expect(content).toContain('wireframe')
  })
})

// ─── Playbook updates ─────────────────────────────────────────────────────────

describe('related playbook updates', () => {
  it('visual-system.md references layouts.md not wireframes.md', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'design', 'visual-system.md'), 'utf8')
    expect(content).toContain('layouts.md')
    expect(content).not.toContain('wireframes.md')
  })

  it('product spec.md includes wireframe task type', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'product', 'spec.md'), 'utf8')
    expect(content).toContain('"wireframe"')
    expect(content).toContain('Interactive wireframe')
  })

  it('engineering common.md references wireframe as visual reference', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'engineering', 'common.md'), 'utf8')
    expect(content).toContain('docs/design/wireframes/index.html')
    expect(content).toContain('visual reference')
  })
})

// ─── Wireframe validation ─────────────────────────────────────────────────────

describe('wireframe validation', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = join(tmpdir(), `wireframe-test-${randomUUID()}`)
    mkdirSync(tmpDir, { recursive: true })
  })

  afterEach(() => {
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true })
  })

  // Inline the validation logic for unit testing without DB singleton
  function checkWireframeExists(projectPath: string) {
    const wireDir = join(projectPath, 'docs', 'design', 'wireframes')
    try {
      if (!existsSync(wireDir)) {
        return { name: 'wireframe_files', passed: false, detail: 'docs/design/wireframes/ directory not found', required: true }
      }
      const htmlFiles = readdirSync(wireDir).filter((f: string) => f.endsWith('.html'))
      if (htmlFiles.length === 0) {
        return { name: 'wireframe_files', passed: false, detail: 'No .html files', required: true }
      }
      const mainFile = join(wireDir, 'index.html')
      if (!existsSync(mainFile)) {
        return { name: 'wireframe_files', passed: false, detail: 'index.html not found', required: true }
      }
      const stat = statSync(mainFile)
      if (stat.size < 500) {
        return { name: 'wireframe_files', passed: false, detail: `Too small (${stat.size} bytes)`, required: true }
      }
      return { name: 'wireframe_files', passed: true, detail: `${htmlFiles.length} file(s)`, required: true }
    } catch {
      return { name: 'wireframe_files', passed: true, detail: 'Could not check', required: false }
    }
  }

  it('fails when wireframes directory does not exist', () => {
    const result = checkWireframeExists(tmpDir)
    expect(result.passed).toBe(false)
    expect(result.detail).toContain('directory not found')
  })

  it('fails when wireframes directory exists but has no HTML files', () => {
    mkdirSync(join(tmpDir, 'docs', 'design', 'wireframes'), { recursive: true })
    writeFileSync(join(tmpDir, 'docs', 'design', 'wireframes', 'styles.css'), 'body {}')
    const result = checkWireframeExists(tmpDir)
    expect(result.passed).toBe(false)
    expect(result.detail).toContain('No .html files')
  })

  it('fails when wireframes directory has HTML but no index.html', () => {
    mkdirSync(join(tmpDir, 'docs', 'design', 'wireframes'), { recursive: true })
    writeFileSync(join(tmpDir, 'docs', 'design', 'wireframes', 'page1.html'), '<html></html>')
    const result = checkWireframeExists(tmpDir)
    expect(result.passed).toBe(false)
    expect(result.detail).toContain('index.html not found')
  })

  it('fails when index.html is too small (<500 bytes)', () => {
    mkdirSync(join(tmpDir, 'docs', 'design', 'wireframes'), { recursive: true })
    writeFileSync(join(tmpDir, 'docs', 'design', 'wireframes', 'index.html'), '<html><body>stub</body></html>')
    const result = checkWireframeExists(tmpDir)
    expect(result.passed).toBe(false)
    expect(result.detail).toContain('Too small')
  })

  it('passes when index.html exists and is large enough', () => {
    mkdirSync(join(tmpDir, 'docs', 'design', 'wireframes'), { recursive: true })
    const html = '<!DOCTYPE html><html><head><title>Wireframe</title></head><body>' + 'x'.repeat(500) + '</body></html>'
    writeFileSync(join(tmpDir, 'docs', 'design', 'wireframes', 'index.html'), html)
    const result = checkWireframeExists(tmpDir)
    expect(result.passed).toBe(true)
  })

  it('passes with multiple HTML files', () => {
    mkdirSync(join(tmpDir, 'docs', 'design', 'wireframes'), { recursive: true })
    const html = '<!DOCTYPE html><html><head><title>Wireframe</title></head><body>' + 'x'.repeat(500) + '</body></html>'
    writeFileSync(join(tmpDir, 'docs', 'design', 'wireframes', 'index.html'), html)
    writeFileSync(join(tmpDir, 'docs', 'design', 'wireframes', 'mobile.html'), html)
    const result = checkWireframeExists(tmpDir)
    expect(result.passed).toBe(true)
    expect(result.detail).toContain('2 file(s)')
  })
})

// ─── Task type in DB ──────────────────────────────────────────────────────────

describe('wireframe task type in DB', () => {
  let db: Database.Database

  beforeEach(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('p1', 'Test', 'design')").run()
  })
  afterEach(() => db.close())

  it('accepts wireframe as task_type', () => {
    expect(() => {
      db.prepare(`
        INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type)
        VALUES ('t1', 'p1', 'design', 'Interactive wireframe', 'design', 'queued', 'wireframe')
      `).run()
    }).not.toThrow()

    const task = db.prepare("SELECT task_type FROM tasks WHERE id = 't1'").get() as any
    expect(task.task_type).toBe('wireframe')
  })

  it('wireframe tasks are queried correctly alongside other task types', () => {
    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type)
      VALUES ('t1', 'p1', 'design', 'Visual system', 'design', 'done', 'feature')
    `).run()
    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, stage, status, task_type)
      VALUES ('t2', 'p1', 'design', 'Wireframe', 'design', 'queued', 'wireframe')
    `).run()

    const tasks = db.prepare("SELECT * FROM tasks WHERE project_id = 'p1' AND stage = 'design' ORDER BY sort_order").all() as any[]
    expect(tasks).toHaveLength(2)
    expect(tasks[0].task_type).toBe('feature')
    expect(tasks[1].task_type).toBe('wireframe')
  })
})

// ─── Token limit (playbook size) ──────────────────────────────────────────────

describe('wireframe playbook token budget', () => {
  it('wireframe playbook under 1500 tokens', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'design', 'wireframe.md'), 'utf8')
    const tokens = Math.round(content.length / 4)
    expect(tokens).toBeLessThanOrEqual(1500)
  })

  it('design common + wireframe assembled under 2000 tokens', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('design', 'wireframe', 'static')
    const tokens = Math.round(pb.length / 4)
    expect(tokens).toBeLessThanOrEqual(2000)
  })
})
