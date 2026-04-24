/**
 * Phase E §04 — planService lifecycle tests (sub-step B).
 * Covers createPlan → getPlan → decidePlan with every action path.
 *
 * Route-level tests (tests/dex-plans-api.test.ts) would require booting the
 * router; the service contract is the interesting surface and matches 1:1
 * with what the route exposes.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let agentConfigService: any
let planService: any
let sessionService: any
let tmpDir: string
let dbPath: string
let sessionId: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-planservice-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  agentConfigService = await import('../server/services/agentConfigService.js')
  agentConfigService.loadAll()
  planService = await import('../server/services/dex/planService.js')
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
  const session = sessionService.ensureGlobalSession()
  sessionId = session.id
}

function insertProject(id: string) {
  sqlite.getDb().prepare(
    'INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)',
  ).run(id, `Project ${id}`, 'build')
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

beforeEach(() => resetWorld())

// ─── createPlan ───────────────────────────────────────────────────────────

describe('planService.createPlan', () => {
  it('persists a dex_messages row with plan_id + plan_json', () => {
    insertProject('pX')
    insertTask('tX1', 'pX')
    const plan = planService.createPlan({
      kind: 'completion',
      projectId: 'pX',
      intent: { intent: 'complete_project', params: {} },
      sessionId,
    })
    expect(plan.id).toBeTruthy()
    const row = sqlite.getDb().prepare('SELECT * FROM dex_messages WHERE plan_id = ?').get(plan.id)
    expect(row).toBeDefined()
    expect(row.role).toBe('dex')
    expect(row.plan_json).toContain(plan.id)
  })

  it('writes a PLAN_PROPOSED audit entry with template-compatible metadata', () => {
    insertProject('pA1')
    insertTask('ta1', 'pA1')
    const plan = planService.createPlan({
      kind: 'completion',
      projectId: 'pA1',
      intent: { intent: 'complete_project', params: {} },
      sessionId,
    })
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_PROPOSED' AND entity_id = ?",
    ).get(plan.id)
    expect(audit).toBeDefined()
    expect(audit.actor).toBe('dex')
    const meta = JSON.parse(audit.metadata_json)
    // These keys are required by notifications/templates.js plan.proposed
    expect(meta.project_name).toBe('Project pA1')
    expect(meta.task_count).toBe(1)
    expect(typeof meta.total_cost_usd).toBe('number')
    expect(typeof meta.total_duration_min).toBe('number')
  })

  it('actor passthrough — caller-supplied actor lands on the PLAN_PROPOSED audit row (L10 cooldown fix)', () => {
    insertProject('pA2')
    insertTask('ta2', 'pA2')
    const plan = planService.createPlan({
      kind: 'completion',
      projectId: 'pA2',
      intent: { intent: 'complete_project', params: {} },
      sessionId,
      actor: 'dex-reconcile',
    })
    const audit = sqlite.getDb().prepare(
      "SELECT actor FROM audit_log WHERE event_type = 'PLAN_PROPOSED' AND entity_id = ?",
    ).get(plan.id)
    expect(audit.actor).toBe('dex-reconcile')
  })

  it('throws when session_id is unknown', () => {
    expect(() => planService.createPlan({
      kind: 'completion',
      projectId: null,
      intent: { intent: 'research', params: {} },
      sessionId: 'nope',
    })).toThrow(/session_not_found/)
  })

  it('throws when sessionId missing', () => {
    expect(() => planService.createPlan({
      kind: 'completion',
      projectId: 'p',
      intent: { intent: 'complete_project', params: {} },
      sessionId: '',
    })).toThrow(/sessionId/)
  })
})

// ─── getPlan ──────────────────────────────────────────────────────────────

describe('planService.getPlan', () => {
  it('returns a parsed plan', () => {
    insertProject('pG')
    insertTask('g1', 'pG')
    const created = planService.createPlan({
      kind: 'completion',
      projectId: 'pG',
      intent: { intent: 'complete_project', params: {} },
      sessionId,
    })
    const plan = planService.getPlan(created.id)
    expect(plan).not.toBeNull()
    expect(plan.id).toBe(created.id)
    expect(plan.tasks).toHaveLength(1)
  })

  it('returns null for unknown id', () => {
    expect(planService.getPlan('nope')).toBeNull()
  })

  it('returns null for empty id', () => {
    expect(planService.getPlan('')).toBeNull()
    expect(planService.getPlan(null)).toBeNull()
  })
})

// ─── decidePlan ───────────────────────────────────────────────────────────

describe('planService.decidePlan', () => {
  it('cancel writes a PLAN_CANCELLED audit and returns cancelled', async () => {
    insertProject('pD1')
    insertTask('d1', 'pD1')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pD1',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const result = await planService.decidePlan(plan.id, { action: 'cancel', notes: 'not now' })
    expect(result.status).toBe('cancelled')
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_CANCELLED' AND entity_id = ?",
    ).get(plan.id)
    expect(audit).toBeDefined()
  })

  it('approve_execute materialises work_queue rows (first queued)', async () => {
    insertProject('pD2')
    insertTask('d2', 'pD2')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pD2',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const result = await planService.decidePlan(plan.id, { action: 'approve_execute' })
    expect(result.status).toBe('approved')
    expect(result.action).toBe('approve_execute')
    expect(result.materialisation.status).toBe('materialised')
    expect(result.materialisation.rows).toBe(1)
    const wq = sqlite.getDb().prepare('SELECT * FROM work_queue WHERE plan_id = ?').get(plan.id)
    expect(wq.status).toBe('queued')
    expect(wq.task_id).toBe('d2')
    expect(wq.plan_sequence).toBe(0)
    // PLAN_APPROVED audit carries first_start for the §05 template
    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'PLAN_APPROVED' AND entity_id = ?",
    ).get(plan.id)
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.first_start).toBeTruthy()
    expect(meta.task_count).toBe(1)
  })

  it('approve_hold materialises as scheduled (no queued row)', async () => {
    insertProject('pD3')
    insertTask('d3', 'pD3')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pD3',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const result = await planService.decidePlan(plan.id, { action: 'approve_hold' })
    expect(result.status).toBe('approved')
    expect(result.materialisation.rows).toBe(1)
    const wq = sqlite.getDb().prepare('SELECT * FROM work_queue WHERE plan_id = ?').get(plan.id)
    expect(wq.status).toBe('scheduled')
  })

  it('propose_cheapest creates a NEW plan and posts it to the same session', async () => {
    insertProject('pD4')
    insertTask('d4', 'pD4')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pD4',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const result = await planService.decidePlan(plan.id, { action: 'propose_cheapest' })
    expect(result.status).toBe('reproposed')
    expect(result.optimize).toBe('cheapest')
    expect(result.plan.id).not.toBe(plan.id)
    // Both plans present in dex_messages
    const rows = sqlite.getDb().prepare(
      'SELECT plan_id FROM dex_messages WHERE plan_id IS NOT NULL ORDER BY created_at',
    ).all()
    expect(rows.map((r: any) => r.plan_id)).toContain(plan.id)
    expect(rows.map((r: any) => r.plan_id)).toContain(result.plan.id)
  })

  it('propose_fastest produces a new plan with optimize=fastest', async () => {
    insertProject('pD5')
    insertTask('d5', 'pD5')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pD5',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const result = await planService.decidePlan(plan.id, { action: 'propose_fastest' })
    expect(result.optimize).toBe('fastest')
  })

  it('throws on unknown action', async () => {
    insertProject('pD6')
    insertTask('d6', 'pD6')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pD6',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    await expect(planService.decidePlan(plan.id, { action: 'detonate' as any }))
      .rejects.toThrow(/Invalid action/)
  })

  it('throws when plan not found', async () => {
    await expect(planService.decidePlan('nope', { action: 'cancel' }))
      .rejects.toThrow(/plan_not_found/)
  })
})

// ─── Idempotent plan storage ──────────────────────────────────────────────

describe('planService — storage', () => {
  it('plan_id column is populated on the dex_messages row', () => {
    insertProject('pS')
    insertTask('s1', 'pS')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pS',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const row = sqlite.getDb().prepare('SELECT plan_id FROM dex_messages WHERE plan_id = ?').get(plan.id)
    expect(row).toBeDefined()
    expect(row.plan_id).toBe(plan.id)
  })

  it('creating two plans makes two distinct rows', () => {
    insertProject('pS2')
    insertTask('s21', 'pS2')
    const a = planService.createPlan({
      kind: 'completion', projectId: 'pS2',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const b = planService.createPlan({
      kind: 'completion', projectId: 'pS2',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    expect(a.id).not.toBe(b.id)
    const count = sqlite.getDb().prepare(
      'SELECT COUNT(*) as n FROM dex_messages WHERE plan_id IS NOT NULL',
    ).get().n
    expect(count).toBe(2)
  })
})
