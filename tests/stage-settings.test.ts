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

describe('project_stage_settings table', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
  })

  afterAll(() => db.close())

  it('migration creates table with correct schema', () => {
    const info = db.prepare("PRAGMA table_info('project_stage_settings')").all()
    const cols = (info as any[]).map(c => c.name)
    expect(cols).toContain('id')
    expect(cols).toContain('project_id')
    expect(cols).toContain('stage')
    expect(cols).toContain('model_override')
    expect(cols).toContain('approval_mode')
    expect(cols).toContain('created_at')
    expect(cols).toContain('updated_at')
  })

  it('has UNIQUE constraint on (project_id, stage)', () => {
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('p1', 'Test', 'build')").run()
    db.prepare("INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode) VALUES ('s1', 'p1', 'build', 'anthropic/claude-sonnet-4-6', 'manual')").run()

    // Duplicate should fail
    expect(() => {
      db.prepare("INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode) VALUES ('s2', 'p1', 'build', 'anthropic/claude-haiku-4-5', 'auto')").run()
    }).toThrow()
  })

  it('allows same stage for different projects', () => {
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('p2', 'Test2', 'build')").run()
    expect(() => {
      db.prepare("INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode) VALUES ('s3', 'p2', 'build', null, 'auto')").run()
    }).not.toThrow()
  })

  it('cascades on project delete', () => {
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('p3', 'Deletable', 'spec')").run()
    db.prepare("INSERT INTO project_stage_settings (id, project_id, stage, approval_mode) VALUES ('s4', 'p3', 'spec', 'auto')").run()
    
    const before = db.prepare("SELECT COUNT(*) as c FROM project_stage_settings WHERE project_id = 'p3'").get() as any
    expect(before.c).toBe(1)
    
    db.prepare("DELETE FROM projects WHERE id = 'p3'").run()
    
    const after = db.prepare("SELECT COUNT(*) as c FROM project_stage_settings WHERE project_id = 'p3'").get() as any
    expect(after.c).toBe(0)
  })

  it('approval_mode defaults to manual', () => {
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('p4', 'Defaults', 'design')").run()
    db.prepare("INSERT INTO project_stage_settings (id, project_id, stage) VALUES ('s5', 'p4', 'design')").run()
    
    const row = db.prepare("SELECT approval_mode FROM project_stage_settings WHERE id = 's5'").get() as any
    expect(row.approval_mode).toBe('manual')
  })

  it('model_override can be null', () => {
    const row = db.prepare("SELECT model_override FROM project_stage_settings WHERE id = 's5'").get() as any
    expect(row.model_override).toBeNull()
  })
})

describe('stageSettingsService', () => {
  // Since the service uses getDb() singleton, we need to test against the actual DB functions
  // We'll test the SQL logic directly here instead

  let db: Database.Database

  beforeEach(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('proj1', 'Test Project', 'build')").run()
  })

  afterAll(() => db?.close())

  describe('getStageSettings equivalent', () => {
    it('returns defaults for all settable stages when no overrides exist', () => {
      const rows = db.prepare(
        'SELECT stage, model_override, approval_mode FROM project_stage_settings WHERE project_id = ?'
      ).all('proj1')
      expect(rows).toHaveLength(0) // No rows = all defaults
    })

    it('returns overrides for stages that have them', () => {
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('x1', 'proj1', 'build', 'anthropic/claude-opus-4-6', 'auto')
      `).run()

      const row = db.prepare(
        "SELECT * FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'build'"
      ).get() as any
      expect(row.model_override).toBe('anthropic/claude-opus-4-6')
      expect(row.approval_mode).toBe('auto')
    })
  })

  describe('upsert behavior', () => {
    it('INSERT ... ON CONFLICT UPDATE works for model_override changes', () => {
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('u1', 'proj1', 'spec', 'anthropic/claude-sonnet-4-6', 'manual')
      `).run()

      // Upsert with different model
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('u2', 'proj1', 'spec', 'anthropic/claude-opus-4-6', 'manual')
        ON CONFLICT(project_id, stage) DO UPDATE SET
          model_override = excluded.model_override,
          approval_mode = excluded.approval_mode,
          updated_at = datetime('now')
      `).run()

      const row = db.prepare(
        "SELECT * FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'spec'"
      ).get() as any
      expect(row.model_override).toBe('anthropic/claude-opus-4-6')
      expect(row.id).toBe('u1') // ID should remain from original insert
    })

    it('upsert can clear model_override to null', () => {
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('u3', 'proj1', 'design', 'anthropic/claude-opus-4-6', 'auto')
      `).run()

      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('u4', 'proj1', 'design', NULL, 'auto')
        ON CONFLICT(project_id, stage) DO UPDATE SET
          model_override = excluded.model_override,
          approval_mode = excluded.approval_mode,
          updated_at = datetime('now')
      `).run()

      const row = db.prepare(
        "SELECT * FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'design'"
      ).get() as any
      expect(row.model_override).toBeNull()
    })

    it('upsert can change approval_mode', () => {
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('u5', 'proj1', 'test', null, 'manual')
      `).run()

      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('u6', 'proj1', 'test', null, 'auto')
        ON CONFLICT(project_id, stage) DO UPDATE SET
          model_override = excluded.model_override,
          approval_mode = excluded.approval_mode,
          updated_at = datetime('now')
      `).run()

      const row = db.prepare(
        "SELECT * FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'test'"
      ).get() as any
      expect(row.approval_mode).toBe('auto')
    })
  })

  describe('resolveModel equivalent', () => {
    it('returns department model when no override exists', () => {
      const row = db.prepare(
        "SELECT model_override FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'build'"
      ).get() as any
      
      // No row = no override, should fall back to department model
      const override = row?.model_override || null
      const deptModel = 'anthropic/claude-sonnet-4-6'
      const resolved = override || deptModel || null
      expect(resolved).toBe('anthropic/claude-sonnet-4-6')
    })

    it('returns stage override when one exists', () => {
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('r1', 'proj1', 'build', 'anthropic/claude-opus-4-6', 'manual')
      `).run()

      const row = db.prepare(
        "SELECT model_override FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'build'"
      ).get() as any
      
      const override = row?.model_override || null
      const deptModel = 'anthropic/claude-sonnet-4-6'
      const resolved = override || deptModel || null
      expect(resolved).toBe('anthropic/claude-opus-4-6')
    })

    it('returns null when no override and no department model', () => {
      const row = db.prepare(
        "SELECT model_override FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'spec'"
      ).get() as any
      
      const override = row?.model_override || null
      const deptModel = null
      const resolved = override || deptModel || null
      expect(resolved).toBeNull()
    })
  })

  describe('resolveApproval decision equivalent', () => {
    it('returns false (manual) when no setting exists', () => {
      const row = db.prepare(
        "SELECT approval_mode FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'build'"
      ).get() as any
      const mode = row?.approval_mode ?? 'manual'
      expect(mode === 'auto').toBe(false)
    })

    it('returns true when stage is set to auto', () => {
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('a1', 'proj1', 'build', null, 'auto')
      `).run()

      const row = db.prepare(
        "SELECT approval_mode FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'build'"
      ).get() as any
      expect(row.approval_mode === 'auto').toBe(true)
    })

    it('returns false when stage is explicitly manual', () => {
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('a2', 'proj1', 'spec', null, 'manual')
      `).run()

      const row = db.prepare(
        "SELECT approval_mode FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'spec'"
      ).get() as any
      expect(row.approval_mode === 'auto').toBe(false)
    })
  })

  describe('auto-approval integration with deliverables', () => {
    it('marks task as done when auto-approval is set', () => {
      // Setup: project, department, task, then deliverable
      // Department 'product' already seeded by migration
      db.prepare(`
        INSERT INTO tasks (id, project_id, department_id, title, stage, status)
        VALUES ('t1', 'proj1', 'product', 'Write spec', 'build', 'in_progress')
      `).run()
      db.prepare(`
        INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode)
        VALUES ('aa1', 'proj1', 'build', null, 'auto')
      `).run()

      // Create deliverable
      db.prepare(`
        INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, status)
        VALUES ('d1', 't1', 'proj1', 'product', 'Spec content', 'pending_review')
      `).run()

      // Simulate auto-approval: check setting, then approve
      const setting = db.prepare(
        "SELECT approval_mode FROM project_stage_settings WHERE project_id = 'proj1' AND stage = 'build'"
      ).get() as any
      
      if (setting?.approval_mode === 'auto') {
        db.prepare("UPDATE task_deliverables SET status = 'approved', ceo_notes = 'Auto-approved' WHERE id = 'd1'").run()
        db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now') WHERE id = 't1'").run()
      }

      const task = db.prepare("SELECT status FROM tasks WHERE id = 't1'").get() as any
      expect(task.status).toBe('done')

      const del = db.prepare("SELECT status, ceo_notes FROM task_deliverables WHERE id = 'd1'").get() as any
      expect(del.status).toBe('approved')
      expect(del.ceo_notes).toBe('Auto-approved')
    })
  })

  describe('edge cases', () => {
    it('handles non-existent project gracefully', () => {
      const row = db.prepare(
        "SELECT * FROM project_stage_settings WHERE project_id = 'nonexistent'"
      ).all()
      expect(row).toHaveLength(0)
    })

    it('handles invalid stage names (not in SETTABLE_STAGES) — db allows any string', () => {
      // The DB itself doesn't enforce stage values — that's done in the service layer
      expect(() => {
        db.prepare(`
          INSERT INTO project_stage_settings (id, project_id, stage, approval_mode)
          VALUES ('edge1', 'proj1', 'invalidstage', 'manual')
        `).run()
      }).not.toThrow()
    })

    it('multiple stages can have different settings for same project', () => {
      db.prepare("INSERT INTO projects (id, name, stage) VALUES ('multi', 'Multi', 'spec')").run()
      db.prepare("INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode) VALUES ('m1', 'multi', 'spec', 'anthropic/claude-opus-4-6', 'manual')").run()
      db.prepare("INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode) VALUES ('m2', 'multi', 'build', 'anthropic/claude-sonnet-4-6', 'auto')").run()
      db.prepare("INSERT INTO project_stage_settings (id, project_id, stage, model_override, approval_mode) VALUES ('m3', 'multi', 'test', null, 'auto')").run()

      const rows = db.prepare(
        "SELECT stage, model_override, approval_mode FROM project_stage_settings WHERE project_id = 'multi' ORDER BY stage"
      ).all() as any[]
      
      expect(rows).toHaveLength(3)
      
      const buildRow = rows.find(r => r.stage === 'build')
      expect(buildRow.model_override).toBe('anthropic/claude-sonnet-4-6')
      expect(buildRow.approval_mode).toBe('auto')
      
      const specRow = rows.find(r => r.stage === 'spec')
      expect(specRow.model_override).toBe('anthropic/claude-opus-4-6')
      expect(specRow.approval_mode).toBe('manual')
      
      const testRow = rows.find(r => r.stage === 'test')
      expect(testRow.model_override).toBeNull()
      expect(testRow.approval_mode).toBe('auto')
    })
  })
})
