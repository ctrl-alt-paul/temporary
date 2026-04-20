/**
 * Phase E §04 §8 — pause / resume / cancel tests (sub-step G).
 * Covers: pauseProject state flips, resumeProject + drift detection,
 * cancelPlan on live work_queue rows, audit entries, idempotency.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let planControl: any
let planService: any
let planMaterialiser: any
let sessionService: any
let tmpDir: string
let dbPath: string
let sessionId: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-control-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  const ac = await import('../server/services/agentConfigService.js')
  ac.loadAll()
  planControl = await import('../server/services/dex/planControlService.js')
  planService = await import('../server/services/dex/planService.js')
  planMaterialiser = await import('../server/services/dex/planMaterialiser.js')
  sessionService = await import('../server/services/dex/sessionService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('DELETE FROM credits_snapshots').run()
  const session = sessionService.ensureGlobalSession()
  sessionId = session.id
}

function insertProject(id: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base = { id, name: `Project ${id}`, stage: 'build', ...extras }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO projects (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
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
  db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function insertWQRow(projectId: string, taskId: string | null, status: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const id = `wq-${Math.random().toString(36).slice(2)}`
  const base = {
    id,
    type: 'task',
    project_id: projectId,
    task_id: taskId,
    title: `WQ ${id}`,
    status,
    schedule_type: status === 'queued' ? 'immediate' : 'once',
    estimated_duration_min: 10,
    scheduled_at: null,
    next_run_at: null,
    plan_id: null,
    plan_sequence: null,
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO work_queue (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
  return id
}

beforeEach(() => resetWorld())

// ─── pauseProject ─────────────────────────────────────────────────────────

describe('pauseProject', () => {
  it('flips queued + scheduled rows to paused; leaves running/completed alone', () => {
    insertProject('pP1')
    insertTask('tp1', 'pP1')
    insertTask('tp2', 'pP1')
    insertTask('tp3', 'pP1')
    insertTask('tp4', 'pP1')
    const idQueued = insertWQRow('pP1', 'tp1', 'queued')
    const idScheduled = insertWQRow('pP1', 'tp2', 'scheduled')
    const idRunning = insertWQRow('pP1', 'tp3', 'running')
    const idCompleted = insertWQRow('pP1', 'tp4', 'completed')

    const result = planControl.pauseProject('pP1')
    expect(result.status).toBe('paused')
    expect(result.rows).toBe(2)

    const statuses = Object.fromEntries(
      sqlite.getDb().prepare('SELECT id, status FROM work_queue WHERE project_id = ?').all('pP1')
        .map((r: any) => [r.id, r.status]),
    )
    expect(statuses[idQueued]).toBe('paused')
    expect(statuses[idScheduled]).toBe('paused')
    expect(statuses[idRunning]).toBe('running')
    expect(statuses[idCompleted]).toBe('completed')
  })

  it('writes PROJECT_PAUSED audit', () => {
    insertProject('pP2')
    insertTask('tp5', 'pP2')
    insertWQRow('pP2', 'tp5', 'queued')
    planControl.pauseProject('pP2', { reason: 'CEO focus block' })
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PROJECT_PAUSED' AND project_id = ?",
    ).get('pP2')
    expect(audit).toBeDefined()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.reason).toBe('CEO focus block')
    expect(meta.rows).toBe(1)
  })

  it('throws when projectId missing', () => {
    expect(() => planControl.pauseProject('')).toThrow(/projectId/)
  })
})

// ─── resumeProject ────────────────────────────────────────────────────────

describe('resumeProject', () => {
  it('flips paused rows back to scheduled + sets next_run_at', () => {
    insertProject('pR1')
    insertTask('tr1', 'pR1')
    insertTask('tr2', 'pR1')
    const a = insertWQRow('pR1', 'tr1', 'paused', { scheduled_at: null })
    const b = insertWQRow('pR1', 'tr2', 'paused', { scheduled_at: '2030-01-01T00:00:00Z' })

    const result = planControl.resumeProject('pR1')
    expect(result.rows).toBe(2)

    const rows = sqlite.getDb().prepare('SELECT id, status, next_run_at FROM work_queue WHERE project_id = ?').all('pR1')
    for (const row of rows as any[]) {
      expect(row.status).toBe('scheduled')
      expect(row.next_run_at).toBeTruthy()
    }
    // Row b had a future scheduled_at — its next_run_at should stay in the future.
    const rowB = (rows as any[]).find(r => r.id === b)
    expect(rowB.next_run_at).toBe('2030-01-01T00:00:00Z')
    // Row a had null scheduled_at — next_run_at should be now-ish (current ISO).
    const rowA = (rows as any[]).find(r => r.id === a)
    expect(new Date(rowA.next_run_at).getTime()).toBeGreaterThan(Date.now() - 60 * 1000)
  })

  it('writes PROJECT_RESUMED audit', () => {
    insertProject('pR2')
    insertTask('tr3', 'pR2')
    insertWQRow('pR2', 'tr3', 'paused')
    planControl.resumeProject('pR2', { reason: 'back from lunch' })
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PROJECT_RESUMED' AND project_id = ?",
    ).get('pR2')
    expect(audit).toBeDefined()
  })

  it('no-op when no paused rows present', () => {
    insertProject('pR3')
    const result = planControl.resumeProject('pR3')
    expect(result.rows).toBe(0)
  })

  it('detects credits drift when provider falls below 10%', () => {
    insertProject('pR4')
    insertTask('tr4', 'pR4')
    insertWQRow('pR4', 'tr4', 'paused', { plan_id: 'plan-drift-1' })
    // Create a plan snapshot for this project in dex_messages
    const planJson = JSON.stringify({
      id: 'plan-drift-1',
      project_id: 'pR4',
      aggregates: { total_cost_usd: 0, credits_required_by_provider: { claude: 1 } },
    })
    sqlite.getDb().prepare(`
      INSERT INTO dex_messages (id, session_id, role, body, plan_json, plan_id, created_at)
      VALUES ('m-drift', ?, 'dex', 'body', ?, 'plan-drift-1', datetime('now'))
    `).run(sessionId, planJson)
    // Insert a credits snapshot that signals 95% used → 5% remaining → drift
    sqlite.getDb().prepare(`
      INSERT INTO credits_snapshots (id, provider, utilization_pct, fetch_ok, captured_at)
      VALUES ('cs-1', 'claude', 95, 1, datetime('now'))
    `).run()
    const result = planControl.resumeProject('pR4')
    expect(result.drift).toContain('claude credits at 5%')
    const drift = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_DRIFT' AND project_id = 'pR4'",
    ).get()
    expect(drift).toBeDefined()
  })
})

// ─── cancelPlan ───────────────────────────────────────────────────────────

describe('cancelPlan', () => {
  it('flips all plan_id rows to cancelled (except terminal statuses)', () => {
    insertProject('pC1')
    insertTask('c1', 'pC1')
    insertTask('c2', 'pC1')
    insertTask('c3', 'pC1')
    insertTask('c4', 'pC1')
    insertWQRow('pC1', 'c1', 'queued', { plan_id: 'planX' })
    insertWQRow('pC1', 'c2', 'scheduled', { plan_id: 'planX' })
    insertWQRow('pC1', 'c3', 'paused', { plan_id: 'planX' })
    insertWQRow('pC1', 'c4', 'completed', { plan_id: 'planX' })

    const result = planControl.cancelPlan('planX', { reason: 'CEO changed mind' })
    expect(result.rows).toBe(3)

    const statuses = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE plan_id = 'planX'",
    ).all().map((r: any) => r.status).sort()
    expect(statuses).toEqual(['cancelled', 'cancelled', 'cancelled', 'completed'])
  })

  it('writes PLAN_CANCELLED audit with plan_id as entity_id', () => {
    insertProject('pC2')
    insertTask('kk', 'pC2')
    insertWQRow('pC2', 'kk', 'queued', { plan_id: 'planY' })
    planControl.cancelPlan('planY')
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_CANCELLED' AND entity_id = 'planY'",
    ).get()
    expect(audit).toBeDefined()
    expect(audit.project_id).toBe('pC2')
  })

  it('no-op when plan has no live rows', () => {
    const result = planControl.cancelPlan('ghost')
    expect(result.rows).toBe(0)
  })

  it('throws when planId missing', () => {
    expect(() => planControl.cancelPlan('')).toThrow(/planId/)
  })
})

// ─── reschedulePlan ───────────────────────────────────────────────────────

describe('reschedulePlan', () => {
  it('shifts all remaining rows by shift_minutes', () => {
    insertProject('pRS1')
    insertTask('rs1', 'pRS1')
    insertTask('rs2', 'pRS1')
    insertWQRow('pRS1', 'rs1', 'queued', {
      plan_id: 'plan-rs', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
    })
    insertWQRow('pRS1', 'rs2', 'scheduled', {
      plan_id: 'plan-rs', plan_sequence: 1,
      scheduled_at: '2026-04-17T12:30:00.000Z',
    })
    const result = planControl.reschedulePlan('plan-rs', { shiftMinutes: 60 })
    expect(result.rows).toBe(2)
    const rows = sqlite.getDb().prepare(
      'SELECT scheduled_at FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all('plan-rs')
    expect(rows[0].scheduled_at).toBe('2026-04-17T13:00:00.000Z')
    expect(rows[1].scheduled_at).toBe('2026-04-17T13:30:00.000Z')
  })

  it('shifts by absolute new_start_at (future time)', () => {
    insertProject('pRS2')
    insertTask('rs3', 'pRS2')
    insertTask('rs4', 'pRS2')
    insertWQRow('pRS2', 'rs3', 'scheduled', {
      plan_id: 'plan-rs2', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
    })
    insertWQRow('pRS2', 'rs4', 'scheduled', {
      plan_id: 'plan-rs2', plan_sequence: 1,
      scheduled_at: '2026-04-17T13:00:00.000Z',
    })
    // newStartAt must be >= now + 10m buffer — pick something clearly future
    // so this test doesn't rot as the calendar moves past 2026-04-17.
    const newStart = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() // +2h
    const expectedSecond = new Date(new Date(newStart).getTime() + 60 * 60 * 1000).toISOString() // +3h
    planControl.reschedulePlan('plan-rs2', { newStartAt: newStart })
    const rows = sqlite.getDb().prepare(
      'SELECT scheduled_at FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all('plan-rs2')
    expect(rows[0].scheduled_at).toBe(newStart)
    expect(rows[1].scheduled_at).toBe(expectedSecond)
  })

  it('rejects newStartAt inside the 10m buffer with RESCHEDULE_PAST_BUFFER', () => {
    insertProject('pRS_past')
    insertTask('rs_past', 'pRS_past')
    insertWQRow('pRS_past', 'rs_past', 'scheduled', {
      plan_id: 'plan-rs-past', plan_sequence: 0,
      scheduled_at: '2099-01-01T10:00:00.000Z',
    })
    // 1 minute in the past → rejected
    const inPast = new Date(Date.now() - 60_000).toISOString()
    expect(() => planControl.reschedulePlan('plan-rs-past', { newStartAt: inPast }))
      .toThrow(/buffer/i)
    // 2 minutes in the future — still inside the 10-minute buffer
    try {
      planControl.reschedulePlan('plan-rs-past', { newStartAt: new Date(Date.now() + 2 * 60_000).toISOString() })
      expect.fail('should have thrown')
    } catch (err: any) {
      expect(err.code).toBe('RESCHEDULE_PAST_BUFFER')
      expect(err.suggestedStartAt).toBeTruthy()
      expect(err.bufferMin).toBe(10)
    }
  })

  it('leaves running + completed rows alone', () => {
    insertProject('pRS3')
    insertTask('rs5', 'pRS3')
    insertTask('rs6', 'pRS3')
    insertWQRow('pRS3', 'rs5', 'running', {
      plan_id: 'plan-rs3', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
    })
    insertWQRow('pRS3', 'rs6', 'scheduled', {
      plan_id: 'plan-rs3', plan_sequence: 1,
      scheduled_at: '2026-04-17T13:00:00.000Z',
    })
    const result = planControl.reschedulePlan('plan-rs3', { shiftMinutes: 60 })
    expect(result.rows).toBe(1)
    const row = sqlite.getDb().prepare(
      "SELECT scheduled_at FROM work_queue WHERE plan_id = 'plan-rs3' AND status = 'running'",
    ).get()
    expect(row.scheduled_at).toBe('2026-04-17T12:00:00.000Z') // unchanged
  })

  it('throws when no shift params', () => {
    expect(() => planControl.reschedulePlan('x')).toThrow(/newStartAt or shiftMinutes/)
  })

  it('writes PLAN_RESCHEDULED audit', () => {
    insertProject('pRS4')
    insertTask('rs7', 'pRS4')
    insertWQRow('pRS4', 'rs7', 'scheduled', {
      plan_id: 'plan-rs4', plan_sequence: 0,
      scheduled_at: '2026-04-17T12:00:00.000Z',
    })
    planControl.reschedulePlan('plan-rs4', { shiftMinutes: 30, reason: 'conflict' })
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_RESCHEDULED' AND entity_id = 'plan-rs4'",
    ).get()
    expect(audit).toBeDefined()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.delta_minutes).toBe(30)
    expect(meta.reason).toBe('conflict')
  })
})

// ─── End-to-end: materialise → pause → resume ─────────────────────────────

describe('end-to-end — materialise then pause/resume', () => {
  it('paused plan rows resume back to scheduled', () => {
    insertProject('pE2E')
    insertTask('e1', 'pE2E')
    insertTask('e2', 'pE2E')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pE2E',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    planMaterialiser.materialisePlan(plan, { action: 'approve_execute' })

    planControl.pauseProject('pE2E')
    const afterPause = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE plan_id = ?",
    ).all(plan.id).map((r: any) => r.status)
    expect(afterPause.every((s: string) => s === 'paused')).toBe(true)

    planControl.resumeProject('pE2E')
    const afterResume = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE plan_id = ?",
    ).all(plan.id).map((r: any) => r.status)
    expect(afterResume.every((s: string) => s === 'scheduled')).toBe(true)
  })
})
