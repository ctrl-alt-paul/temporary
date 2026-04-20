/**
 * Phase E §04 §6 — stage standup tests (sub-step E).
 * Covers: posting a standup, idempotency, risk derivation from decision
 * records, template fields, no shipped tasks, no next task.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let standupService: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-standup-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  standupService = await import('../server/services/dex/standupService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_run_attempts').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
}

function insertProject(id: string, name = `Project ${id}`) {
  sqlite.getDb().prepare(
    'INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)',
  ).run(id, name, 'build')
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

function insertAttempt(taskId: string, decision: any, cost = 0) {
  const db = sqlite.getDb()
  db.prepare(`
    INSERT INTO task_run_attempts (
      id, task_id, attempt, started_at, status, decision_json, cost_usd
    ) VALUES (?, ?, 1, datetime('now'), 'succeeded', ?, ?)
  `).run(`att-${taskId}`, taskId, JSON.stringify(decision), cost)
}

beforeEach(() => resetWorld())

// ─── Happy path ───────────────────────────────────────────────────────────

describe('postStageStandup — happy path', () => {
  it('posts a message with kind=stage_standup and writes STAGE_STANDUP audit', () => {
    insertProject('pS1', 'Gloworm')
    insertTask('t1', 'pS1', { stage: 'build', status: 'done' })
    insertTask('t2', 'pS1', { stage: 'build', status: 'done' })
    insertTask('t3', 'pS1', { stage: 'test', status: 'queued' })

    const result = standupService.postStageStandup('pS1', 'build', 'test')
    expect(result.status).toBe('posted')
    expect(result.shipped).toBe(2)

    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get()
    expect(msg).toBeDefined()
    expect(msg.body).toContain('Gloworm')
    expect(msg.body).toContain('Shipped: 2 task')

    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'STAGE_STANDUP' AND project_id = ?",
    ).get('pS1')
    expect(audit).toBeDefined()
  })

  it('template mentions the next pending task in the new stage', () => {
    insertProject('pS2')
    insertTask('n1', 'pS2', { stage: 'build', status: 'done' })
    insertTask('n2', 'pS2', { stage: 'test', status: 'queued', title: 'QA run', estimated_duration_min: 12 })
    standupService.postStageStandup('pS2', 'build', 'test')
    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get()
    expect(msg.body).toContain('Next: QA run')
    expect(msg.body).toContain('est 12m')
  })

  it('shows "no pending tasks" when the new stage is empty', () => {
    insertProject('pS3')
    insertTask('done1', 'pS3', { stage: 'build', status: 'done' })
    standupService.postStageStandup('pS3', 'build', 'test')
    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get()
    expect(msg.body).toContain('(no pending tasks')
  })
})

// ─── Idempotency ──────────────────────────────────────────────────────────

describe('postStageStandup — idempotency', () => {
  it('a second call for the same transition is skipped', () => {
    insertProject('pI')
    insertTask('i1', 'pI', { stage: 'build', status: 'done' })
    standupService.postStageStandup('pI', 'build', 'test')
    const second = standupService.postStageStandup('pI', 'build', 'test')
    expect(second.status).toBe('skipped')
    const count = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get().n
    expect(count).toBe(1)
  })
})

// ─── Risks ────────────────────────────────────────────────────────────────

describe('postStageStandup — risks from decision records', () => {
  it('flags tasks that ran at tier floor', () => {
    insertProject('pR1')
    insertTask('r1', 'pR1', { stage: 'build', status: 'done', title: 'Floor task' })
    insertAttempt('r1', { chosen: { tier: 2 }, effective_floor: 2 })
    standupService.postStageStandup('pR1', 'build', 'test')
    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get()
    expect(msg.body).toContain('Floor task')
    expect(msg.body).toContain('ran at tier floor')
  })

  it('flags CEO-forced overrides', () => {
    insertProject('pR2')
    insertTask('r2', 'pR2', { stage: 'build', status: 'done', title: 'Forced task' })
    insertAttempt('r2', {
      chosen: { tier: 3 },
      effective_floor: 2,
      override: { type: 'ceo_forced', at: '2026-04-17T12:00:00Z', rationale: 'test' },
    })
    standupService.postStageStandup('pR2', 'build', 'test')
    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get()
    expect(msg.body).toContain('CEO override of a quality-floor veto')
  })

  it('no risks flagged when decisions are clean', () => {
    insertProject('pR3')
    insertTask('r3', 'pR3', { stage: 'build', status: 'done' })
    insertAttempt('r3', { chosen: { tier: 1 }, effective_floor: 3 })
    standupService.postStageStandup('pR3', 'build', 'test')
    const msg = sqlite.getDb().prepare(
      "SELECT * FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get()
    expect(msg.body).toContain('Risks flagged: none')
  })
})

// ─── Concern #006 — status='done' enum (slice L2) ────────────────────────

describe("postStageStandup — listShippedTasks matches tasks.status='done'", () => {
  it('counts done tasks (not legacy "completed") in the shipped roll-up', () => {
    insertProject('p006a')
    insertTask('a1', 'p006a', { stage: 'build', status: 'done' })
    insertTask('a2', 'p006a', { stage: 'build', status: 'done' })
    insertTask('a3', 'p006a', { stage: 'build', status: 'in_progress' }) // not shipped
    const result = standupService.postStageStandup('p006a', 'build', 'test')
    expect(result.status).toBe('posted')
    expect(result.shipped).toBe(2)
    const msg = sqlite.getDb().prepare(
      "SELECT body FROM dex_messages WHERE body LIKE '%Stage standup%'",
    ).get() as any
    expect(msg.body).toContain('Shipped: 2 task')
  })

  it('legacy status="completed" rows are NOT counted as shipped (regression check)', () => {
    insertProject('p006b')
    insertTask('b1', 'p006b', { stage: 'build', status: 'completed' }) // wrong enum
    insertTask('b2', 'p006b', { stage: 'build', status: 'done' })
    const result = standupService.postStageStandup('p006b', 'build', 'test')
    expect(result.shipped).toBe(1)
  })
})

// ─── Validation ───────────────────────────────────────────────────────────

describe('postStageStandup — validation', () => {
  it('throws when arguments missing', () => {
    expect(() => standupService.postStageStandup('', 'build', 'test')).toThrow()
    expect(() => standupService.postStageStandup('p', '', 'test')).toThrow()
    expect(() => standupService.postStageStandup('p', 'build', '')).toThrow()
  })

  it('skips when project not found', () => {
    const result = standupService.postStageStandup('ghost', 'build', 'test')
    expect(result.status).toBe('skipped')
    expect(result.reason).toBe('project_not_found')
  })
})
