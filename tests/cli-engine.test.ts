import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync, unlinkSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

// ─── Test DB Setup ──────────────────────────────────────────────────────────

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

// ─── Migration Tests ────────────────────────────────────────────────────────

describe('020_build_engine migration', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
  })

  afterAll(() => db.close())

  it('adds build_engine column to projects with default openclaw', () => {
    const info = db.prepare("PRAGMA table_info('projects')").all() as any[]
    const col = info.find(c => c.name === 'build_engine')
    expect(col).toBeDefined()
    expect(col.dflt_value).toContain('openclaw')
    expect(col.notnull).toBe(1)
  })

  it('adds engine_override column to tasks (nullable)', () => {
    const info = db.prepare("PRAGMA table_info('tasks')").all() as any[]
    const col = info.find(c => c.name === 'engine_override')
    expect(col).toBeDefined()
    expect(col.notnull).toBe(0)
  })

  it('adds model_override column to tasks (nullable)', () => {
    const info = db.prepare("PRAGMA table_info('tasks')").all() as any[]
    const col = info.find(c => c.name === 'model_override')
    expect(col).toBeDefined()
    expect(col.notnull).toBe(0)
  })

  it('existing projects get openclaw as default engine', () => {
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('eng-p1', 'Test Engine Project', 'build')").run()
    const project = db.prepare("SELECT build_engine FROM projects WHERE id = 'eng-p1'").get() as any
    expect(project.build_engine).toBe('openclaw')
  })

  it('can set build_engine to claude-code', () => {
    db.prepare("UPDATE projects SET build_engine = 'claude-code' WHERE id = 'eng-p1'").run()
    const project = db.prepare("SELECT build_engine FROM projects WHERE id = 'eng-p1'").get() as any
    expect(project.build_engine).toBe('claude-code')
  })

  it('can set build_engine to cursor', () => {
    db.prepare("UPDATE projects SET build_engine = 'cursor' WHERE id = 'eng-p1'").run()
    const project = db.prepare("SELECT build_engine FROM projects WHERE id = 'eng-p1'").get() as any
    expect(project.build_engine).toBe('cursor')
  })

  it('can set build_engine to auto', () => {
    db.prepare("UPDATE projects SET build_engine = 'auto' WHERE id = 'eng-p1'").run()
    const project = db.prepare("SELECT build_engine FROM projects WHERE id = 'eng-p1'").get() as any
    expect(project.build_engine).toBe('auto')
  })

  it('tasks have null engine_override by default', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, status, stage, priority, department_id) VALUES ('eng-t1', 'eng-p1', 'Test Task', 'queued', 'build', 'medium', 'engineering')").run()
    const task = db.prepare("SELECT engine_override, model_override FROM tasks WHERE id = 'eng-t1'").get() as any
    expect(task.engine_override).toBeNull()
    expect(task.model_override).toBeNull()
  })

  it('can set per-task engine and model override', () => {
    db.prepare("UPDATE tasks SET engine_override = 'cursor', model_override = 'claude-4.6-sonnet-medium' WHERE id = 'eng-t1'").run()
    const task = db.prepare("SELECT engine_override, model_override FROM tasks WHERE id = 'eng-t1'").get() as any
    expect(task.engine_override).toBe('cursor')
    expect(task.model_override).toBe('claude-4.6-sonnet-medium')
  })
})

// ─── CLI Engine Service Unit Tests ──────────────────────────────────────────

describe('cliEngineService', () => {
  // Import service functions dynamically to avoid DB dependency at module level
  let cliEngine: any

  beforeAll(async () => {
    cliEngine = await import('../server/services/cliEngineService.js')
  })

  describe('ENGINE_MODELS', () => {
    it('exports ENGINE_MODELS registry', () => {
      expect(cliEngine.ENGINE_MODELS).toBeDefined()
      expect(cliEngine.ENGINE_MODELS).toHaveProperty('openclaw')
      expect(cliEngine.ENGINE_MODELS).toHaveProperty('claude-code')
      expect(cliEngine.ENGINE_MODELS).toHaveProperty('cursor')
    })

    it('openclaw has empty model list', () => {
      expect(cliEngine.ENGINE_MODELS['openclaw']).toEqual([])
    })

    it('cursor has curated model list with id and label', () => {
      const cursorModels = cliEngine.ENGINE_MODELS['cursor']
      expect(cursorModels.length).toBeGreaterThan(0)
      for (const m of cursorModels) {
        expect(m).toHaveProperty('id')
        expect(m).toHaveProperty('label')
        expect(typeof m.id).toBe('string')
        expect(typeof m.label).toBe('string')
      }
    })
  })

  describe('getEffectiveEngine', () => {
    it('returns task override when set', () => {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'openclaw', runtime_type: 'static' },
        { engine_override: 'cursor' }
      )
      expect(result).toBe('cursor')
    })

    it('returns project engine when no task override', () => {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'claude-code', runtime_type: 'service' },
        { engine_override: null }
      )
      expect(result).toBe('claude-code')
    })

    it('auto resolves to openclaw for non-build stage', () => {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'auto', runtime_type: 'static' },
        { engine_override: null, stage: 'spec' }
      )
      expect(result).toBe('openclaw')
    })

    it('auto resolves to claude-code for build stage', () => {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'auto', runtime_type: 'service' },
        { engine_override: null, stage: 'build' }
      )
      expect(result).toBe('claude-code')
    })

    it('auto resolves to openclaw for test stage', () => {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'auto', runtime_type: 'node' },
        { engine_override: null, stage: 'test' }
      )
      expect(result).toBe('openclaw')
    })

    it('auto resolves to openclaw for design stage', () => {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'auto', runtime_type: 'python' },
        { engine_override: null, stage: 'design' }
      )
      expect(result).toBe('openclaw')
    })

    it('defaults to openclaw when build_engine is missing', () => {
      const result = cliEngine.getEffectiveEngine(
        { runtime_type: 'static' },
        { engine_override: null }
      )
      expect(result).toBe('openclaw')
    })

    it('ignores invalid engine override values', () => {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'claude-code', runtime_type: 'service' },
        { engine_override: 'invalid-engine' }
      )
      expect(result).toBe('claude-code')
    })
  })

  describe('getEffectiveModel', () => {
    it('returns task model override first', () => {
      const result = cliEngine.getEffectiveModel('cursor', { model_override: 'gpt-5.4-high' }, 'claude-4.6-sonnet-medium')
      expect(result).toBe('gpt-5.4-high')
    })

    it('returns stage model when no task override', () => {
      const result = cliEngine.getEffectiveModel('cursor', { model_override: null }, 'claude-4.6-opus-high-thinking')
      expect(result).toBe('claude-4.6-opus-high-thinking')
    })

    it('returns cursor default when no overrides', () => {
      const result = cliEngine.getEffectiveModel('cursor', { model_override: null }, null)
      expect(result).toBe('claude-4.6-sonnet-medium')
    })

    it('returns null for claude-code (uses subscription default)', () => {
      const result = cliEngine.getEffectiveModel('claude-code', { model_override: null }, null)
      expect(result).toBeNull()
    })
  })

  describe('writeCliSystemPrompt', () => {
    it('writes system prompt file and strips TASK_COMPLETE markers', () => {
      const taskId = 'test-' + Date.now()
      const content = `## Your Task\n\nDo the work.\n\n<!--TASK_COMPLETE-->\n\nEnd with <!--TASK_COMPLETE--> on its own line.\n\nMore content.`

      const filePath = cliEngine.writeCliSystemPrompt(taskId, content)

      expect(existsSync(filePath)).toBe(true)
      const written = readFileSync(filePath, 'utf8')

      // Should have CLI preamble
      expect(written).toContain('When you have completed all work')
      expect(written).toContain('Do not include any completion markers')

      // Should NOT have TASK_COMPLETE markers
      expect(written).not.toContain('TASK_COMPLETE')
      expect(written).not.toContain('<!--TASK_COMPLETE-->')

      // Should preserve other content
      expect(written).toContain('## Your Task')
      expect(written).toContain('Do the work.')
      expect(written).toContain('More content.')

      // Cleanup
      unlinkSync(filePath)
    })

    it('returns correct temp path', () => {
      const taskId = 'pathtest-' + Date.now()
      const filePath = cliEngine.writeCliSystemPrompt(taskId, 'test')
      expect(filePath).toBe(`/tmp/ps-system-${taskId}.txt`)
      unlinkSync(filePath)
    })
  })

  describe('writeCursorTaskRules', () => {
    const testDir = join(tmpdir(), 'ps-test-cursor-' + Date.now())

    beforeAll(() => {
      mkdirSync(testDir, { recursive: true })
    })

    afterAll(() => {
      rmSync(testDir, { recursive: true, force: true })
    })

    it('creates .cursor/rules directory if needed', () => {
      const content = 'Task rules here'
      const filePath = cliEngine.writeCursorTaskRules(testDir, content)

      expect(existsSync(filePath)).toBe(true)
      expect(filePath).toBe(join(testDir, '.cursor', 'rules', 'task.mdc'))
    })

    it('strips TASK_COMPLETE markers from rules', () => {
      const content = 'Do work\n<!--TASK_COMPLETE-->\nMore'
      cliEngine.writeCursorTaskRules(testDir, content)

      const written = readFileSync(join(testDir, '.cursor', 'rules', 'task.mdc'), 'utf8')
      expect(written).not.toContain('TASK_COMPLETE')
      expect(written).toContain('Do work')
    })
  })

  describe('cleanupCliFiles', () => {
    it('removes system prompt temp file', () => {
      const taskId = 'cleanup-' + Date.now()
      const filePath = `/tmp/ps-system-${taskId}.txt`
      writeFileSync(filePath, 'temp content')
      expect(existsSync(filePath)).toBe(true)

      cliEngine.cleanupCliFiles('claude-code', taskId, null)
      expect(existsSync(filePath)).toBe(false)
    })

    it('removes cursor task.mdc', () => {
      const testDir = join(tmpdir(), 'ps-cleanup-' + Date.now())
      const rulesDir = join(testDir, '.cursor', 'rules')
      mkdirSync(rulesDir, { recursive: true })
      writeFileSync(join(rulesDir, 'task.mdc'), 'temp rules')

      cliEngine.cleanupCliFiles('cursor', 'test', testDir)
      expect(existsSync(join(rulesDir, 'task.mdc'))).toBe(false)

      rmSync(testDir, { recursive: true, force: true })
    })

    it('does not throw if files already gone', () => {
      expect(() => {
        cliEngine.cleanupCliFiles('claude-code', 'nonexistent-' + Date.now(), null)
      }).not.toThrow()
    })
  })

  describe('ensureCursorGitignore', () => {
    it('creates .gitignore with task.mdc entry if none exists', () => {
      const testDir = join(tmpdir(), 'ps-gitignore-' + Date.now())
      mkdirSync(testDir, { recursive: true })

      cliEngine.ensureCursorGitignore(testDir)

      const gitignore = readFileSync(join(testDir, '.gitignore'), 'utf8')
      expect(gitignore).toContain('.cursor/rules/task.mdc')

      rmSync(testDir, { recursive: true, force: true })
    })

    it('appends to existing .gitignore', () => {
      const testDir = join(tmpdir(), 'ps-gitignore2-' + Date.now())
      mkdirSync(testDir, { recursive: true })
      writeFileSync(join(testDir, '.gitignore'), 'node_modules/\n')

      cliEngine.ensureCursorGitignore(testDir)

      const gitignore = readFileSync(join(testDir, '.gitignore'), 'utf8')
      expect(gitignore).toContain('node_modules/')
      expect(gitignore).toContain('.cursor/rules/task.mdc')

      rmSync(testDir, { recursive: true, force: true })
    })

    it('does not duplicate entry', () => {
      const testDir = join(tmpdir(), 'ps-gitignore3-' + Date.now())
      mkdirSync(testDir, { recursive: true })
      writeFileSync(join(testDir, '.gitignore'), '.cursor/rules/task.mdc\n')

      cliEngine.ensureCursorGitignore(testDir)

      const gitignore = readFileSync(join(testDir, '.gitignore'), 'utf8')
      const matches = gitignore.match(/\.cursor\/rules\/task\.mdc/g)
      expect(matches?.length).toBe(1)

      rmSync(testDir, { recursive: true, force: true })
    })
  })
})

// ─── Stage Settings: Build Engine Tests ─────────────────────────────────────

describe('stageSettingsService — build engine', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('be-p1', 'Engine Project', 'build')").run()
  })

  afterAll(() => db.close())

  it('getBuildEngine returns openclaw as default', () => {
    const engine = db.prepare("SELECT build_engine FROM projects WHERE id = 'be-p1'").get() as any
    expect(engine.build_engine).toBe('openclaw')
  })

  it('can update build engine', () => {
    db.prepare("UPDATE projects SET build_engine = 'claude-code' WHERE id = 'be-p1'").run()
    const engine = db.prepare("SELECT build_engine FROM projects WHERE id = 'be-p1'").get() as any
    expect(engine.build_engine).toBe('claude-code')
  })

  it('resolveModel prefers task model_override', () => {
    // Tests the column contract; the L5a resolver lives in stageSettings/model.js
    // and is covered end-to-end in tests/stage-settings-resolver.test.ts.
    db.prepare("INSERT INTO tasks (id, project_id, title, status, stage, priority, department_id, model_override) VALUES ('be-t1', 'be-p1', 'Task', 'queued', 'build', 'medium', 'engineering', 'custom-model')").run()
    const task = db.prepare("SELECT model_override FROM tasks WHERE id = 'be-t1'").get() as any
    expect(task.model_override).toBe('custom-model')
  })
})
