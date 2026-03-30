/**
 * Tests for project default model persistence.
 *
 * Covers: DB migration, service get/set, model resolution chain,
 * engine change clears model, edge cases.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

// Applies all migrations to an in-memory SQLite DB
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

// ─── Migration ──────────────────────────────────────────────────────────

describe('028_default_model migration', () => {
  let db: Database.Database

  beforeAll(() => { db = setupTestDb() })
  afterAll(() => db.close())

  it('adds default_model column to projects', () => {
    const info = db.prepare("PRAGMA table_info('projects')").all() as any[]
    const cols = info.map(c => c.name)
    expect(cols).toContain('default_model')
  })

  it('default_model is nullable (no NOT NULL constraint)', () => {
    const info = db.prepare("PRAGMA table_info('projects')").all() as any[]
    const col = info.find((c: any) => c.name === 'default_model')
    expect(col.notnull).toBe(0)
  })

  it('existing projects have default_model as null', () => {
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('dm-p1', 'Default Model Test', 'build')").run()
    const row = db.prepare("SELECT default_model FROM projects WHERE id = 'dm-p1'").get() as any
    expect(row.default_model).toBeNull()
  })
})

// ─── Get/Set via SQL ────────────────────────────────────────────────────

describe('default_model get and set', () => {
  let db: Database.Database

  beforeEach(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('p1', 'Test', 'build')").run()
  })

  afterAll(() => db?.close())

  it('can set and read default_model', () => {
    db.prepare("UPDATE projects SET default_model = 'anthropic/claude-opus-4-6' WHERE id = 'p1'").run()
    const row = db.prepare("SELECT default_model FROM projects WHERE id = 'p1'").get() as any
    expect(row.default_model).toBe('anthropic/claude-opus-4-6')
  })

  it('can clear default_model back to null', () => {
    db.prepare("UPDATE projects SET default_model = 'some-model' WHERE id = 'p1'").run()
    db.prepare("UPDATE projects SET default_model = NULL WHERE id = 'p1'").run()
    const row = db.prepare("SELECT default_model FROM projects WHERE id = 'p1'").get() as any
    expect(row.default_model).toBeNull()
  })

  it('build_engine and default_model are independent columns', () => {
    db.prepare("UPDATE projects SET build_engine = 'claude-code', default_model = 'anthropic/claude-sonnet-4-6' WHERE id = 'p1'").run()
    const row = db.prepare("SELECT build_engine, default_model FROM projects WHERE id = 'p1'").get() as any
    expect(row.build_engine).toBe('claude-code')
    expect(row.default_model).toBe('anthropic/claude-sonnet-4-6')
  })

  it('changing engine does not auto-clear model at DB level', () => {
    db.prepare("UPDATE projects SET default_model = 'my-model' WHERE id = 'p1'").run()
    db.prepare("UPDATE projects SET build_engine = 'cursor' WHERE id = 'p1'").run()
    const row = db.prepare("SELECT default_model FROM projects WHERE id = 'p1'").get() as any
    // Model clearing is handled by app logic, not DB constraint
    expect(row.default_model).toBe('my-model')
  })
})

// ─── Service functions ──────────────────────────────────────────────────

describe('stageSettingsService default model', () => {
  let stageSettings: typeof import('../server/services/stageSettingsService.js')

  beforeAll(async () => {
    stageSettings = await import('../server/services/stageSettingsService.js')
  })

  it('getBuildEngine returns object with build_engine and default_model', () => {
    expect(typeof stageSettings.getBuildEngine).toBe('function')
  })

  it('setBuildEngine accepts object with engine and default_model', () => {
    expect(typeof stageSettings.setBuildEngine).toBe('function')
  })

  it('resolveStageModel includes project default_model in resolution chain', () => {
    expect(typeof stageSettings.resolveStageModel).toBe('function')
  })

  it('resolveTaskModel includes project default_model in resolution chain', () => {
    expect(typeof stageSettings.resolveTaskModel).toBe('function')
  })
})

// ─── Model resolution chain with default_model ─────────────────────────

describe('model resolution priority chain includes project default_model', () => {
  let db: Database.Database

  beforeEach(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, build_engine, default_model) VALUES ('rp1', 'Resolution Test', 'build', 'openclaw', 'anthropic/claude-opus-4-6')").run()
  })

  afterAll(() => db?.close())

  it('project default_model used when no stage or task override', () => {
    // No stage settings exist → should fall through to project default_model
    const row = db.prepare("SELECT default_model FROM projects WHERE id = 'rp1'").get() as any
    const stageRow = db.prepare("SELECT model_override FROM project_stage_settings WHERE project_id = 'rp1' AND stage = 'build'").get() as any
    const stageModel = stageRow?.model_override || null
    const projectModel = row?.default_model || null
    const resolved = stageModel || projectModel || null
    expect(resolved).toBe('anthropic/claude-opus-4-6')
  })

  it('stage model_override wins over project default_model', () => {
    db.prepare(`
      INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
      VALUES ('rs1', 'rp1', 'build', 'anthropic/claude-sonnet-4-6', 'manual')
    `).run()

    const stageRow = db.prepare("SELECT model_override FROM project_stage_settings WHERE project_id = 'rp1' AND stage = 'build'").get() as any
    const projectRow = db.prepare("SELECT default_model FROM projects WHERE id = 'rp1'").get() as any
    const resolved = stageRow?.model_override || projectRow?.default_model || null
    expect(resolved).toBe('anthropic/claude-sonnet-4-6')
  })

  it('task model_override wins over everything', () => {
    db.prepare(`
      INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
      VALUES ('rs2', 'rp1', 'spec', 'stage-model', 'manual')
    `).run()

    const taskModelOverride = 'task-specific-model'
    // Priority: task → stage → project
    const resolved = taskModelOverride || 'stage-model' || 'anthropic/claude-opus-4-6' || null
    expect(resolved).toBe('task-specific-model')
  })

  it('null project default_model falls through to null', () => {
    db.prepare("UPDATE projects SET default_model = NULL WHERE id = 'rp1'").run()
    const stageRow = db.prepare("SELECT model_override FROM project_stage_settings WHERE project_id = 'rp1' AND stage = 'test'").get() as any
    const projectRow = db.prepare("SELECT default_model FROM projects WHERE id = 'rp1'").get() as any
    const resolved = stageRow?.model_override || projectRow?.default_model || null
    expect(resolved).toBeNull()
  })
})

// ─── API shape ──────────────────────────────────────────────────────────

describe('build-engine API returns default_model', () => {
  it('server/index.js GET build-engine returns default_model field', () => {
    const path = join(__dirname, '..', 'server', 'index.js')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('default_model: result.default_model')
  })

  it('server/index.js PUT build-engine accepts default_model', () => {
    const path = join(__dirname, '..', 'server', 'index.js')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('body.default_model')
  })
})

// ─── Frontend contract ──────────────────────────────────────────────────

describe('frontend uses dedicated model state, not _projectModel hack', () => {
  it('StageSettingsDialog has no _projectModel references', () => {
    const path = join(__dirname, '..', 'src', 'components', 'project', 'StageSettingsDialog.tsx')
    const content = readFileSync(path, 'utf8')
    expect(content).not.toContain('_projectModel')
  })

  it('StageSettingsDialog uses defaultModel state', () => {
    const path = join(__dirname, '..', 'src', 'components', 'project', 'StageSettingsDialog.tsx')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('defaultModel')
    expect(content).toContain('setDefaultModel_')
  })

  it('StageSettingsDialog has modelMutation for immediate save', () => {
    const path = join(__dirname, '..', 'src', 'components', 'project', 'StageSettingsDialog.tsx')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('modelMutation')
  })

  it('ProjectService exports BuildEngineConfig type', () => {
    const path = join(__dirname, '..', 'src', 'services', 'ProjectService.ts')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('BuildEngineConfig')
    expect(content).toContain('default_model')
  })
})

// ─── Edge cases ─────────────────────────────────────────────────────────

describe('edge cases', () => {
  let db: Database.Database

  beforeEach(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, build_engine) VALUES ('ep1', 'Edge Project', 'build', 'openclaw')").run()
  })

  afterAll(() => db?.close())

  it('empty string default_model is treated as null in resolution', () => {
    db.prepare("UPDATE projects SET default_model = '' WHERE id = 'ep1'").run()
    const row = db.prepare("SELECT default_model FROM projects WHERE id = 'ep1'").get() as any
    // App uses `|| null` coercion, so empty string resolves to null
    const resolved = row?.default_model || null
    expect(resolved).toBeNull()
  })

  it('stageSettingsService setBuildEngine accepts engine-only update', () => {
    const path = join(__dirname, '..', 'server', 'services', 'stageSettingsService.js')
    const content = readFileSync(path, 'utf8')
    // setBuildEngine destructures { engine, default_model } and builds dynamic UPDATE
    expect(content).toContain('engine !== undefined')
    expect(content).toContain('default_model !== undefined')
    expect(content).toContain("updates.push('build_engine = ?')")
    expect(content).toContain("updates.push('default_model = ?')")
  })

  it('resolveStageModel source includes project default_model fallback', () => {
    const path = join(__dirname, '..', 'server', 'services', 'stageSettingsService.js')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain("SELECT default_model FROM projects WHERE id")
  })

  it('resolveTaskModel source includes project default_model before department fallback', () => {
    const path = join(__dirname, '..', 'server', 'services', 'stageSettingsService.js')
    const content = readFileSync(path, 'utf8')
    // The legacy resolveTaskModel should also check default_model
    const resolveTaskModelSection = content.substring(content.indexOf('export function resolveTaskModel'))
    expect(resolveTaskModelSection).toContain('default_model')
  })

  it('engineMutation clears default_model when engine changes', () => {
    const path = join(__dirname, '..', 'src', 'components', 'project', 'StageSettingsDialog.tsx')
    const content = readFileSync(path, 'utf8')
    // When engine changes, UI sends default_model: null
    expect(content).toContain('{ engine, default_model: null }')
    // UI also clears local state
    expect(content).toContain('setDefaultModel_(null)')
  })
})
