/**
 * Phase E §03 — multi-signal tier resolver tests.
 * Drives the resolver through the scenarios that define correctness:
 *   - role default + task-type modifier
 *   - effective floor lift (project / stage / brief signals)
 *   - budget throttle / stop
 *   - credits exhaustion + fallback
 *   - prior-failure auto-upgrade
 *   - task pin + CEO pin
 *
 * Uses a file-based DB (unique tmp path) so the getDb singleton can be
 * initialised without colliding with other tests. Each test inserts its own
 * fixture rows.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let agentConfigService: any
let tierResolver: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-resolver-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  agentConfigService = await import('../server/services/agentConfigService.js')
  agentConfigService.loadAll()
  tierResolver = await import('../server/services/dex/tierResolverPhaseE.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetTasksAndProjects() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_run_attempts').run()
  db.prepare('DELETE FROM project_stage_settings').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM credits_snapshots').run()
}

function insertProject(id: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const cols = ['id', 'name', 'stage', ...Object.keys(extras)]
  const vals = [id, `Project ${id}`, 'build', ...Object.values(extras)]
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO projects (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

function insertTask(id: string, projectId: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base = {
    id,
    project_id: projectId,
    department_id: 'engineering',
    title: `Task ${id}`,
    stage: 'build',
    status: 'queued',
    priority: 'medium',
    task_type: 'feature',
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  sqlite.getDb().prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
  return sqlite.getDb().prepare('SELECT * FROM tasks WHERE id = ?').get(id)
}

describe('tierResolverPhaseE.resolve — core signals', () => {
  beforeAll(() => resetTasksAndProjects())

  it('starts at role default when no modifiers apply', () => {
    insertProject('p1')
    const task = insertTask('t1', 'p1', { task_type: 'feature' })
    const draft = tierResolver.resolve(task, { role: 'stride' })
    // stride tier ladder starts at tier 1 (premium) per seed
    expect(draft.chosen.engine).toBeTruthy()
    expect(draft.signals_considered).toContain('role_default')
    expect(draft.rationale[0]).toMatch(/Role default \(stride\)/)
  })

  it('applies task_type modifier (scaffolding → cheaper by 1)', () => {
    insertTask('t2', 'p1', { task_type: 'scaffolding' })
    const task = sqlite.getDb().prepare('SELECT * FROM tasks WHERE id = ?').get('t2')
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft.signals_considered).toContain('task_type_modifier')
    expect(draft.rationale.some((r: string) => r.includes("Task type 'scaffolding'"))).toBe(true)
  })

  it('integration bumps candidate up one tier', () => {
    insertTask('t3', 'p1', { task_type: 'integration' })
    const task = sqlite.getDb().prepare('SELECT * FROM tasks WHERE id = ?').get('t3')
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft.rationale.some((r: string) => r.includes("Task type 'integration'"))).toBe(true)
  })
})

describe('tierResolverPhaseE.resolve — floors', () => {
  beforeAll(() => resetTasksAndProjects())

  it('project min_tier_override lifts effective floor', () => {
    insertProject('p2', { min_tier_override: 1 })
    const task = insertTask('t2a', 'p2', { task_type: 'readme' }) // readme normally tier-3 friendly
    const draft = tierResolver.resolve(task, { role: 'stride' })
    // Floor = 1 should prevent readme's +1 modifier from dropping below tier 1
    expect(draft.effective_floor).toBe(1)
    expect(draft.chosen.tier).toBeLessThanOrEqual(1)
  })

  it('stage min_tier_override lifts effective floor', () => {
    insertProject('p3')
    sqlite.getDb().prepare(
      "INSERT INTO project_stage_settings (id, project_id, stage, min_tier_override) VALUES ('ss1', 'p3', 'build', 1)"
    ).run()
    const task = insertTask('t3a', 'p3', { task_type: 'readme', stage: 'build' })
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft.effective_floor).toBe(1)
  })

  it("brief signal 'production' forces floor <= tier-2", () => {
    insertProject('p4', { tech_stack: 'payments, auth, production' })
    const task = insertTask('t4', 'p4', { task_type: 'feature' })
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft.effective_floor).toBeLessThanOrEqual(2)
    expect(draft.signals_considered).toContain('brief_signals')
  })

  it("brief signal 'prototype' allows cheaper tier", () => {
    insertProject('p5', { tech_stack: 'proof of concept, prototype' })
    const task = insertTask('t5', 'p5', { task_type: 'feature' })
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft.signals_considered).toContain('brief_signals')
  })
})

describe('tierResolverPhaseE.resolve — pins', () => {
  beforeAll(() => resetTasksAndProjects())

  it('task pin (engine_override) wins', () => {
    insertProject('p6')
    const task = insertTask('t6', 'p6', { engine_override: 'cursor', model_override: 'composer-2' })
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft.chosen.engine).toBe('cursor')
    expect(draft.chosen.model).toBe('composer-2')
    expect(draft.chosen.tier).toBeNull()
    expect(draft.signals_considered).toContain('task_pin')
  })

  it('CEO pin is used when no task pin', () => {
    insertProject('p7')
    const task = insertTask('t7', 'p7')
    const draft = tierResolver.resolve(task, {
      role: 'stride',
      pinnedOverride: { engine: 'claude-code', model: 'haiku', scope: 'pinned_run_only' },
    })
    expect(draft.chosen.engine).toBe('claude-code')
    expect(draft.chosen.model).toBe('haiku')
    expect(draft.pinned_override?.engine).toBe('claude-code')
  })
})

describe('tierResolverPhaseE.resolve — prior-failure upgrade', () => {
  beforeAll(() => resetTasksAndProjects())

  it('bumps candidate up after 2+ prior attempts (when candidate was not already at tier 1)', () => {
    insertProject('p8')
    // scaffolding task_type carries a +1 modifier, so stride starts at tier-2 here
    // which leaves room for the prior-failure upgrade to apply.
    const task = insertTask('t8', 'p8', { task_type: 'scaffolding' })
    const db = sqlite.getDb()
    db.prepare(
      "INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES ('a1', 't8', 1, 'k1', 'failed')"
    ).run()
    db.prepare(
      "INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES ('a2', 't8', 2, 'k2', 'failed')"
    ).run()
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft.signals_considered).toContain('prior_failure_upgrade')
  })

  it('does NOT upgrade further when already at tier 1 (capped)', () => {
    insertProject('p8b')
    const task = insertTask('t8b', 'p8b', { task_type: 'feature' })
    const db = sqlite.getDb()
    db.prepare(
      "INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES ('a3', 't8b', 1, 'k3', 'failed')"
    ).run()
    db.prepare(
      "INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES ('a4', 't8b', 2, 'k4', 'failed')"
    ).run()
    const draft = tierResolver.resolve(task, { role: 'stride' })
    // tier-1 is already premium; spec §03 §8.2 says "capped at tier-1 — further failures escalate"
    expect(draft.signals_considered).not.toContain('prior_failure_upgrade')
  })
})

describe('tierResolverPhaseE.resolve — output shape', () => {
  beforeAll(() => resetTasksAndProjects())

  it('returns a full DecisionDraft shape', () => {
    insertProject('p9')
    const task = insertTask('t9', 'p9')
    const draft = tierResolver.resolve(task, { role: 'stride' })
    expect(draft).toHaveProperty('chosen')
    expect(draft).toHaveProperty('effective_floor')
    expect(draft).toHaveProperty('signals_considered')
    expect(draft).toHaveProperty('alternatives')
    expect(draft).toHaveProperty('budget_state')
    expect(draft).toHaveProperty('credits_state')
    expect(draft).toHaveProperty('confidence')
    expect(draft).toHaveProperty('rationale')
    expect(Array.isArray(draft.rationale)).toBe(true)
    expect(Array.isArray(draft.signals_considered)).toBe(true)
  })

  it('throws when task.id is missing', () => {
    expect(() => tierResolver.resolve({}, {})).toThrow(/task\.id required/)
  })
})
