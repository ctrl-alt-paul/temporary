/**
 * Phase E §09 §8 — cascade shift on task completion tests (sub-step §09-E).
 * Covers: overrun cascade (strict mode), early finish ignored (strict),
 * early finish cascade (pack-forward), non-plan rows left alone,
 * PLAN_DELAYED / PLAN_PACKED audits, downstream rows only.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let planCascade: any
let settingsService: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-cascade-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  planCascade = await import('../server/services/dex/planCascadeService.js')
  settingsService = await import('../server/services/dex/settingsService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
  settingsService.set('scheduling_pack_mode', 'strict')
}

function insertProject(id: string) {
  sqlite.getDb().prepare(
    'INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)',
  ).run(id, `Project ${id}`, 'build')
}

function insertTask(id: string, projectId: string) {
  sqlite.getDb().prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
    VALUES (?, ?, 'engineering', ?, 'build', 'queued', 'medium', 'feature')
  `).run(id, projectId, `Task ${id}`)
}

function insertWQRow(projectId: string, taskId: string | null, status: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const id = `wq-${Math.random().toString(36).slice(2)}`
  const base = {
    id,
    type: 'task',
    project_id: projectId,
    task_id: taskId,
    title: extras.title || `WQ ${id}`,
    status,
    schedule_type: 'once',
    estimated_duration_min: extras.estimated_duration_min ?? 30,
    scheduled_at: extras.scheduled_at ?? null,
    next_run_at: extras.next_run_at ?? null,
    plan_id: extras.plan_id ?? null,
    plan_sequence: extras.plan_sequence ?? null,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO work_queue (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
  return id
}

beforeEach(() => resetWorld())

// ─── No-ops ───────────────────────────────────────────────────────────────

describe('handleJobCompletion — no plan membership', () => {
  it('returns no_plan when job has no plan_id', () => {
    insertProject('pN1')
    insertTask('t1', 'pN1')
    const id = insertWQRow('pN1', 't1', 'completed', { scheduled_at: '2026-04-17T12:00:00.000Z' })
    const result = planCascade.handleJobCompletion(id, '2026-04-17T13:00:00.000Z')
    expect(result.status).toBe('no_plan')
  })

  it('pipeline-mode job (no scheduled_at, no downstream) returns no_drift', () => {
    insertProject('pN2')
    insertTask('t2', 'pN2')
    const id = insertWQRow('pN2', 't2', 'completed', { plan_id: 'p-none', plan_sequence: 0 })
    const result = planCascade.handleJobCompletion(id, '2026-04-17T13:00:00.000Z')
    expect(result.status).toBe('no_drift')
  })

  it('pipeline-mode job promotes the next plan row to queued+next_run_at=now', () => {
    insertProject('pN3')
    insertTask('tA', 'pN3')
    insertTask('tB', 'pN3')
    const trigger = insertWQRow('pN3', 'tA', 'completed', {
      plan_id: 'p-pipeline', plan_sequence: 0,
    })
    const nextId = insertWQRow('pN3', 'tB', 'scheduled', {
      plan_id: 'p-pipeline', plan_sequence: 1,
    })
    const result = planCascade.handleJobCompletion(trigger, '2026-04-17T13:00:00.000Z')
    expect(result.status).toBe('pipeline_promoted')
    expect(result.promoted_id).toBe(nextId)
    const row = sqlite.getDb().prepare('SELECT status, next_run_at FROM work_queue WHERE id = ?').get(nextId)
    expect(row.status).toBe('queued')
    expect(row.next_run_at).toBeTruthy()
  })
})

// ─── Overrun cascade (strict) ─────────────────────────────────────────────

describe('handleJobCompletion — overrun', () => {
  it('shifts all downstream plan rows by delta', () => {
    insertProject('pO1')
    insertTask('o1', 'pO1')
    insertTask('o2', 'pO1')
    insertTask('o3', 'pO1')
    const trigger = insertWQRow('pO1', 'o1', 'completed', {
      plan_id: 'pl-over', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
      estimated_duration_min: 30,
    })
    insertWQRow('pO1', 'o2', 'scheduled', {
      plan_id: 'pl-over', plan_sequence: 1,
      scheduled_at: '2026-04-17T12:30:00.000Z',
      estimated_duration_min: 30,
    })
    insertWQRow('pO1', 'o3', 'scheduled', {
      plan_id: 'pl-over', plan_sequence: 2,
      scheduled_at: '2026-04-17T13:00:00.000Z',
      estimated_duration_min: 30,
    })
    // Trigger finished at 12:45 (planned end 12:30) — 15m overrun
    const result = planCascade.handleJobCompletion(trigger, '2026-04-17T12:45:00.000Z')
    expect(result.status).toBe('cascaded')
    expect(result.delta_minutes).toBe(15)
    expect(result.rows).toBe(2)

    const rows = sqlite.getDb().prepare(
      "SELECT plan_sequence, scheduled_at FROM work_queue WHERE plan_id = 'pl-over' ORDER BY plan_sequence",
    ).all()
    expect(rows[1].scheduled_at).toBe('2026-04-17T12:45:00.000Z') // shifted +15m
    expect(rows[2].scheduled_at).toBe('2026-04-17T13:15:00.000Z') // shifted +15m
    // Trigger's own row is unchanged (it's completed, we don't shift it)
  })

  it('ignores negative delta in strict mode', () => {
    insertProject('pO2')
    insertTask('o4', 'pO2')
    insertTask('o5', 'pO2')
    const trigger = insertWQRow('pO2', 'o4', 'completed', {
      plan_id: 'pl-strict', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
      estimated_duration_min: 30,
    })
    insertWQRow('pO2', 'o5', 'scheduled', {
      plan_id: 'pl-strict', plan_sequence: 1,
      scheduled_at: '2026-04-17T12:30:00.000Z',
      estimated_duration_min: 30,
    })
    // Finished 10m early
    const result = planCascade.handleJobCompletion(trigger, '2026-04-17T12:20:00.000Z')
    expect(result.status).toBe('no_drift')
    const row = sqlite.getDb().prepare(
      "SELECT scheduled_at FROM work_queue WHERE plan_id = 'pl-strict' AND plan_sequence = 1",
    ).get()
    expect(row.scheduled_at).toBe('2026-04-17T12:30:00.000Z') // unchanged
  })

  it('writes PLAN_DELAYED audit on cascade', () => {
    insertProject('pO3')
    insertTask('o6', 'pO3')
    insertTask('o7', 'pO3')
    const trigger = insertWQRow('pO3', 'o6', 'completed', {
      plan_id: 'pl-audit', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
      estimated_duration_min: 30,
      title: 'Slow task',
    })
    insertWQRow('pO3', 'o7', 'scheduled', {
      plan_id: 'pl-audit', plan_sequence: 1,
      scheduled_at: '2026-04-17T12:30:00.000Z',
      estimated_duration_min: 30,
    })
    planCascade.handleJobCompletion(trigger, '2026-04-17T12:45:00.000Z')
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_DELAYED' AND entity_id = 'pl-audit'",
    ).get()
    expect(audit).toBeDefined()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.delta_minutes).toBe(15)
    expect(meta.task_title).toBe('Slow task')
  })
})

// ─── Pack-forward mode (retired; scheduled_at is a hard floor) ───────────

describe('handleJobCompletion — early finish stays put regardless of pack mode', () => {
  beforeEach(() => settingsService.set('scheduling_pack_mode', 'pack-forward'))

  it('does not shift downstream rows forward on early finish', () => {
    insertProject('pPF1')
    insertTask('pf1', 'pPF1')
    insertTask('pf2', 'pPF1')
    const trigger = insertWQRow('pPF1', 'pf1', 'completed', {
      plan_id: 'pl-packed', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
      estimated_duration_min: 30,
    })
    insertWQRow('pPF1', 'pf2', 'scheduled', {
      plan_id: 'pl-packed', plan_sequence: 1,
      scheduled_at: '2026-04-17T12:30:00.000Z',
      estimated_duration_min: 30,
      next_run_at: '2026-04-17T12:30:00.000Z',
    })
    const result = planCascade.handleJobCompletion(trigger, '2026-04-17T12:20:00.000Z')
    expect(result.status).toBe('no_drift')
    expect(result.delta_minutes).toBe(-10)
    const row = sqlite.getDb().prepare(
      "SELECT scheduled_at, next_run_at FROM work_queue WHERE plan_id = 'pl-packed' AND plan_sequence = 1",
    ).get()
    // scheduled_at is a floor — early finish must leave it untouched
    expect(row.scheduled_at).toBe('2026-04-17T12:30:00.000Z')
    expect(row.next_run_at).toBe('2026-04-17T12:30:00.000Z')
  })

  it('does not write a PLAN_PACKED audit on early finish', () => {
    insertProject('pPF2')
    insertTask('pf3', 'pPF2')
    insertTask('pf4', 'pPF2')
    const trigger = insertWQRow('pPF2', 'pf3', 'completed', {
      plan_id: 'pl-pack-audit', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
      estimated_duration_min: 30,
    })
    insertWQRow('pPF2', 'pf4', 'scheduled', {
      plan_id: 'pl-pack-audit', plan_sequence: 1,
      scheduled_at: '2026-04-17T12:30:00.000Z',
      estimated_duration_min: 30,
    })
    planCascade.handleJobCompletion(trigger, '2026-04-17T12:20:00.000Z')
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_PACKED' AND entity_id = 'pl-pack-audit'",
    ).get()
    expect(audit).toBeUndefined()
  })
})
