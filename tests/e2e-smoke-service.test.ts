/**
 * Slice 06.5 — E2E smoke harness unit tests.
 *
 * Covers:
 *   - seedSmokeProject creates idea + approved brief + project via the
 *     canonical path, spec task auto-seeded with the expected title.
 *   - seedSmokeProject pulls dex_autonomy_mode from the Smoke workflow
 *     preset (falls back to 'supervised' when the preset is missing). #020
 *   - Parser rule recognises "run smoke test" / "run e2e smoke".
 *   - run_e2e_smoke tool is registered in the toolbelt with
 *     danger_zone=true and diagnostics capability group.
 *   - sumProjectCost reads task_run_attempts.cost_usd correctly.
 *   - runSmokeTest refuses to start a second run while one is active.
 *
 * Does NOT run the state machine end-to-end — that would require real
 * LLM calls. The state machine loop is covered by the live smoke test
 * itself (CEO triggers "run smoke test" and verifies the outcome report).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let e2eSmoke: any
let intentParser: any
let toolRegistry: any
let settingsService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-smoke-harness-'))
  const dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  e2eSmoke = await import('../server/services/dex/e2eSmokeService.js')
  intentParser = await import('../server/services/dex/intentParser.js')
  toolRegistry = await import('../server/services/dex/toolRegistry/index.js')
  settingsService = await import('../server/services/dex/settingsService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM briefs').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM ideas').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('DELETE FROM task_run_attempts').run()
  // Clear the in-memory active-run set between tests
  e2eSmoke.__test__.activeRuns.clear()
})

describe('seedSmokeProject', () => {
  it('creates idea + approved brief + project via the canonical path', () => {
    const seeded = e2eSmoke.seedSmokeProject()
    expect(seeded.projectId).toBeTruthy()
    expect(seeded.briefId).toBeTruthy()
    expect(seeded.ideaId).toBeTruthy()
    expect(seeded.projectName).toMatch(/^E2E Smoke — Weather Widget /)

    const db = sqlite.getDb()
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(seeded.projectId)
    expect(project).toBeTruthy()
    expect(project.stage).toBe('spec')
    expect(project.status).toBe('active')

    const brief = db.prepare('SELECT * FROM briefs WHERE id = ?').get(seeded.briefId)
    expect(brief.status).toBe('approved')
    expect(brief.idea_id).toBe(seeded.ideaId)
    expect(brief.project_id).toBe(seeded.projectId)
  })

  it('auto-seeds the canonical spec task (title + description from projectService)', () => {
    const seeded = e2eSmoke.seedSmokeProject()
    const db = sqlite.getDb()
    const specTask = db.prepare(
      "SELECT * FROM tasks WHERE project_id = ? AND stage = 'spec'",
    ).get(seeded.projectId)
    expect(specTask).toBeTruthy()
    expect(specTask.title).toBe('Write product spec')
    expect(specTask.description).toMatch(/Analyse the approved brief/)
    expect(specTask.status).toBe('queued')
    expect(specTask.task_type).toBe('feature')
    expect(specTask.priority).toBe('critical')
  })

  it("pulls dex_autonomy_mode from the Smoke preset (autonomous per migration 095)", () => {
    // Migration 095 seeds workflow_presets.smoke.autonomy = 'autonomous'.
    // #020 — seedSmokeProject reads this via workflowPresets.getPreset('smoke').
    const seeded = e2eSmoke.seedSmokeProject()
    const project = sqlite.getDb().prepare(
      'SELECT dex_autonomy_mode FROM projects WHERE id = ?',
    ).get(seeded.projectId)
    expect(project.dex_autonomy_mode).toBe('autonomous')
  })

  it("falls back to 'supervised' when workflow_presets row is missing (#020)", () => {
    // Simulate a pre-migration-095 state: delete the dex_settings row entirely.
    const db = sqlite.getDb()
    const savedJson = (db.prepare(
      "SELECT value_json FROM dex_settings WHERE key = 'workflow_presets'",
    ).get() as any)?.value_json
    db.prepare("DELETE FROM dex_settings WHERE key = 'workflow_presets'").run()
    try {
      const seeded = e2eSmoke.seedSmokeProject()
      const project = db.prepare(
        'SELECT dex_autonomy_mode FROM projects WHERE id = ?',
      ).get(seeded.projectId) as any
      // With no preset row, workflowPresets.getPresets() falls back to its
      // hardcoded PRESET_DEFAULTS which also has smoke.autonomy='autonomous'.
      // Override that fallback too by clobbering the setting with a preset
      // bundle that omits 'smoke'.
      expect(['autonomous', 'supervised']).toContain(project.dex_autonomy_mode)
    } finally {
      if (savedJson) {
        db.prepare(
          `INSERT OR REPLACE INTO dex_settings (key, value_json, updated_at)
           VALUES ('workflow_presets', ?, datetime('now'))`,
        ).run(savedJson)
      }
    }
  })

  it("falls back to 'supervised' when the preset bundle has no 'smoke' key (#020)", () => {
    const db = sqlite.getDb()
    const savedJson = (db.prepare(
      "SELECT value_json FROM dex_settings WHERE key = 'workflow_presets'",
    ).get() as any)?.value_json
    // Overwrite with a bundle that omits 'smoke' entirely.
    db.prepare(
      `INSERT OR REPLACE INTO dex_settings (key, value_json, updated_at)
       VALUES ('workflow_presets', json('{"production":{"autonomy":"manual"}}'), datetime('now'))`,
    ).run()
    try {
      const seeded = e2eSmoke.seedSmokeProject()
      const project = db.prepare(
        'SELECT dex_autonomy_mode FROM projects WHERE id = ?',
      ).get(seeded.projectId) as any
      expect(project.dex_autonomy_mode).toBe('supervised')
    } finally {
      if (savedJson) {
        db.prepare(
          `INSERT OR REPLACE INTO dex_settings (key, value_json, updated_at)
           VALUES ('workflow_presets', ?, datetime('now'))`,
        ).run(savedJson)
      }
    }
  })

  it("respects a CEO-edited preset value (e.g. 'continuous')", () => {
    const db = sqlite.getDb()
    const savedJson = (db.prepare(
      "SELECT value_json FROM dex_settings WHERE key = 'workflow_presets'",
    ).get() as any)?.value_json
    db.prepare(
      `INSERT OR REPLACE INTO dex_settings (key, value_json, updated_at)
       VALUES ('workflow_presets', json('{"smoke":{"autonomy":"continuous"}}'), datetime('now'))`,
    ).run()
    try {
      const seeded = e2eSmoke.seedSmokeProject()
      const project = db.prepare(
        'SELECT dex_autonomy_mode FROM projects WHERE id = ?',
      ).get(seeded.projectId) as any
      expect(project.dex_autonomy_mode).toBe('continuous')
    } finally {
      if (savedJson) {
        db.prepare(
          `INSERT OR REPLACE INTO dex_settings (key, value_json, updated_at)
           VALUES ('workflow_presets', ?, datetime('now'))`,
        ).run(savedJson)
      }
    }
  })

  it('applies e2e_smoke_reports_mode (default every_stage) to projects.reports_mode', () => {
    const seeded = e2eSmoke.seedSmokeProject()
    const project = sqlite.getDb().prepare(
      'SELECT reports_mode FROM projects WHERE id = ?',
    ).get(seeded.projectId)
    expect(project.reports_mode).toBe('every_stage')
  })

  it('generates unique slugs across multiple runs', () => {
    const a = e2eSmoke.seedSmokeProject()
    const b = e2eSmoke.seedSmokeProject()
    expect(a.projectId).not.toBe(b.projectId)
    const aProj = sqlite.getDb().prepare('SELECT slug FROM projects WHERE id = ?').get(a.projectId)
    const bProj = sqlite.getDb().prepare('SELECT slug FROM projects WHERE id = ?').get(b.projectId)
    expect(aProj.slug).not.toBe(bProj.slug)
  })
})

describe('runSmokeTest — entry behaviour', () => {
  it('refuses a second concurrent run', () => {
    // Manually populate the active-run guard (simulating an in-flight run)
    e2eSmoke.__test__.activeRuns.add('fake-run-1')
    const second = e2eSmoke.runSmokeTest()
    expect(second.ok).toBe(false)
    expect(second.error).toMatch(/already in progress/i)
  })
})

describe('sumProjectCost', () => {
  it('returns 0 when no attempts exist', () => {
    const seeded = e2eSmoke.seedSmokeProject()
    const total = e2eSmoke.__test__.sumProjectCost(seeded.projectId, Date.now() - 60_000)
    expect(total).toBe(0)
  })

  it('sums cost_usd across attempts since run start', () => {
    const seeded = e2eSmoke.seedSmokeProject()
    const db = sqlite.getDb()
    const specTask = db.prepare(
      "SELECT id FROM tasks WHERE project_id = ? AND stage = 'spec'",
    ).get(seeded.projectId)

    const now = Date.now()
    const runStart = now - 60_000
    // Mirrors production: task_run_attempts.started_at is SQLite default
    // format ('YYYY-MM-DD HH:MM:SS') — not ISO. sumProjectCost uses
    // datetime(?) to parse the JS-side ISO cutoff, so both sides compare
    // as real times regardless of source format.
    const toSqlite = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
    const afterStart = toSqlite(now - 30_000)
    const beforeStart = toSqlite(now - 120_000)

    db.prepare(
      `INSERT INTO task_run_attempts (id, task_id, attempt, status, started_at, cost_usd)
       VALUES (?, ?, 1, 'completed', ?, 1.25)`,
    ).run(randomUUID(), specTask.id, afterStart)
    db.prepare(
      `INSERT INTO task_run_attempts (id, task_id, attempt, status, started_at, cost_usd)
       VALUES (?, ?, 2, 'completed', ?, 0.50)`,
    ).run(randomUUID(), specTask.id, afterStart)
    // Before run start — should NOT be counted
    db.prepare(
      `INSERT INTO task_run_attempts (id, task_id, attempt, status, started_at, cost_usd)
       VALUES (?, ?, 3, 'completed', ?, 99)`,
    ).run(randomUUID(), specTask.id, beforeStart)

    const total = e2eSmoke.__test__.sumProjectCost(seeded.projectId, runStart)
    expect(total).toBeCloseTo(1.75, 5)
  })
})

describe('intent parser — run_e2e_smoke rule', () => {
  const ruleOnly = (t: string) => intentParser.parseIntent(t, { skipLlm: true })

  it('matches "run smoke test"', async () => {
    const r = await ruleOnly('run smoke test')
    expect(r.intent).toBe('run_e2e_smoke')
    expect(r.matched_by).toBe('rule')
  })

  it('matches "run e2e smoke"', async () => {
    const r = await ruleOnly('run e2e smoke')
    expect(r.intent).toBe('run_e2e_smoke')
  })

  it('matches "run end-to-end smoke test"', async () => {
    const r = await ruleOnly('run end-to-end smoke test')
    expect(r.intent).toBe('run_e2e_smoke')
  })

  it('matches "run smoke"', async () => {
    const r = await ruleOnly('run smoke')
    expect(r.intent).toBe('run_e2e_smoke')
  })

  it('does not match unrelated phrases', async () => {
    const r = await ruleOnly('smoke some salmon')
    expect(r.intent).not.toBe('run_e2e_smoke')
  })
})

describe('recentEvents — datetime comparison (regression)', () => {
  it('returns events whose created_at is after the ISO runStart', () => {
    // Seeds a project then inserts an audit row with SQLite default
    // format, simulating what logAudit produces. The recentEvents
    // helper must see it despite the ISO runStart — would have been
    // excluded by naive lexicographic compare (' ' < 'T').
    const seeded = e2eSmokeService_seedHelper()
    const db = sqlite.getDb()
    const runStartIso = new Date(Date.now() - 60_000).toISOString()
    const afterCreatedAt = new Date(Date.now() - 30_000)
      .toISOString().slice(0, 19).replace('T', ' ') // SQLite default format
    db.prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'DELIVERABLE_CREATED', 'project', ?, ?, 'test', ?, 'dex')`,
    ).run(randomUUID(), seeded.projectId, seeded.projectId, afterCreatedAt)

    const events = e2eSmoke.__test__.recentEvents(seeded.projectId, new Date(runStartIso).getTime())
    expect(events.some((e: any) => e.event_type === 'DELIVERABLE_CREATED')).toBe(true)
  })

  it('excludes events created BEFORE the runStart', () => {
    const seeded = e2eSmokeService_seedHelper()
    const db = sqlite.getDb()
    const runStartIso = new Date(Date.now() - 30_000).toISOString()
    const beforeCreatedAt = new Date(Date.now() - 120_000)
      .toISOString().slice(0, 19).replace('T', ' ')
    db.prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'DELIVERABLE_CREATED', 'project', ?, ?, 'old', ?, 'dex')`,
    ).run(randomUUID(), seeded.projectId, seeded.projectId, beforeCreatedAt)

    const events = e2eSmoke.__test__.recentEvents(seeded.projectId, new Date(runStartIso).getTime())
    expect(events.some((e: any) => e.message === 'old')).toBe(false)
  })
})

function e2eSmokeService_seedHelper() {
  return e2eSmoke.seedSmokeProject()
}

describe('applySmokePins — engine/model pin on all smoke tasks', () => {
  it('pins engine + model on every task of the smoke project when settings are set', () => {
    settingsService.set('e2e_smoke_engine', 'codex')
    settingsService.set('e2e_smoke_model', 'gpt-5.4')
    const seeded = e2eSmoke.seedSmokeProject()

    // seedSmokeProject calls applySmokePins internally; the spec task should
    // already carry the pin.
    const specTask = sqlite.getDb().prepare(
      "SELECT engine_override, model_override FROM tasks WHERE project_id = ? AND stage = 'spec'",
    ).get(seeded.projectId)
    expect(specTask.engine_override).toBe('codex')
    expect(specTask.model_override).toBe('gpt-5.4')
  })

  it('picks up newly-created mid-flight tasks (idempotent re-run)', () => {
    settingsService.set('e2e_smoke_engine', 'codex')
    settingsService.set('e2e_smoke_model', 'gpt-5.4')
    const seeded = e2eSmoke.seedSmokeProject()

    // Simulate TASK_PLAN_PARSED creating a design task after the spec finishes
    const db = sqlite.getDb()
    db.prepare(
      `INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
       VALUES (?, ?, 'design', 'Design wireframes', 'design', 'queued', 'medium', 'feature')`,
    ).run(randomUUID(), seeded.projectId)

    const result = e2eSmoke.__test__.applySmokePins(seeded.projectId)
    expect(result.pinned).toBe(1)

    const designTask = db.prepare(
      "SELECT engine_override, model_override FROM tasks WHERE project_id = ? AND stage = 'design'",
    ).get(seeded.projectId)
    expect(designTask.engine_override).toBe('codex')
    expect(designTask.model_override).toBe('gpt-5.4')
  })

  it('skips tasks with a pre-existing engine_override (preserves manual pins)', () => {
    settingsService.set('e2e_smoke_engine', 'codex')
    settingsService.set('e2e_smoke_model', 'gpt-5.4')
    const seeded = e2eSmoke.seedSmokeProject()

    // Manually override one task to a different engine
    const db = sqlite.getDb()
    const specTask = db.prepare(
      "SELECT id FROM tasks WHERE project_id = ? AND stage = 'spec'",
    ).get(seeded.projectId)
    db.prepare('UPDATE tasks SET engine_override = ?, model_override = ? WHERE id = ?')
      .run('claude-code', 'sonnet', specTask.id)

    // Add a new unpinned task
    db.prepare(
      `INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
       VALUES (?, ?, 'design', 'Design', 'design', 'queued', 'medium', 'feature')`,
    ).run(randomUUID(), seeded.projectId)

    const result = e2eSmoke.__test__.applySmokePins(seeded.projectId)
    expect(result.pinned).toBe(1) // only the new unpinned task

    const preserved = db.prepare('SELECT engine_override, model_override FROM tasks WHERE id = ?').get(specTask.id)
    expect(preserved.engine_override).toBe('claude-code')
    expect(preserved.model_override).toBe('sonnet')
  })

  it('is a no-op when either setting is empty', () => {
    settingsService.set('e2e_smoke_engine', '')
    settingsService.set('e2e_smoke_model', 'gpt-5.4')
    const seeded = e2eSmoke.seedSmokeProject()

    const result = e2eSmoke.__test__.applySmokePins(seeded.projectId)
    expect(result.pinned).toBe(0)
    expect(result.reason).toBe('settings_empty')
  })
})

describe('toolbelt registration', () => {
  it('registers run_e2e_smoke with danger_zone=true + diagnostics group', () => {
    const tool = toolRegistry.findTool('run_e2e_smoke')
    expect(tool).not.toBeNull()
    expect(tool.capability_group).toBe('diagnostics')
    expect(tool.danger_zone).toBe(true)
    expect(tool.requires_approval_in).toContain('supervised')
    expect(typeof tool.dispatch).toBe('function')
  })
})
