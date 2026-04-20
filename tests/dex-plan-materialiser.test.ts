/**
 * Phase E §04 §5 — plan materialiser tests (sub-step D).
 * Covers: work_queue row creation, sequencing, immediate vs hold status,
 * idempotency (double-click guard), empty-plan audit, depends_on chain,
 * config_json decision capture, PLAN_MATERIALISED audit entry.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let agentConfigService: any
let planService: any
let planMaterialiser: any
let sessionService: any
let tmpDir: string
let dbPath: string
let sessionId: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-materialiser-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  agentConfigService = await import('../server/services/agentConfigService.js')
  agentConfigService.loadAll()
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

function makeAndMaterialise(projectId: string, action: string, taskIds: string[]) {
  const plan = planService.createPlan({
    kind: 'completion',
    projectId,
    intent: { intent: 'complete_project', params: {} },
    sessionId,
  })
  expect(plan.tasks.map((t: any) => t.task_id).sort()).toEqual(taskIds.slice().sort())
  return { plan, result: planMaterialiser.materialisePlan(plan, { action }) }
}

beforeEach(() => resetWorld())

// ─── Happy paths ──────────────────────────────────────────────────────────

describe('materialisePlan — approve_execute', () => {
  it('first row queued, rest scheduled', () => {
    insertProject('pE1')
    insertTask('e1', 'pE1')
    insertTask('e2', 'pE1')
    insertTask('e3', 'pE1')
    const { plan, result } = makeAndMaterialise('pE1', 'approve_execute', ['e1', 'e2', 'e3'])
    expect(result.rows).toBe(3)
    const rows = sqlite.getDb().prepare(
      'SELECT * FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all(plan.id)
    expect(rows.map((r: any) => r.status)).toEqual(['queued', 'scheduled', 'scheduled'])
    expect(rows.map((r: any) => r.plan_sequence)).toEqual([0, 1, 2])
  })

  it('chains rows via depends_on_job_id', () => {
    insertProject('pE2')
    insertTask('c1', 'pE2')
    insertTask('c2', 'pE2')
    const { plan } = makeAndMaterialise('pE2', 'approve_execute', ['c1', 'c2'])
    const rows = sqlite.getDb().prepare(
      'SELECT id, depends_on_job_id FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all(plan.id)
    expect(rows[0].depends_on_job_id).toBeNull()
    expect(rows[1].depends_on_job_id).toBe(rows[0].id)
  })

  it('persists the plan-time decision in config_json', () => {
    insertProject('pE3')
    insertTask('d1', 'pE3')
    const { plan } = makeAndMaterialise('pE3', 'approve_execute', ['d1'])
    const row = sqlite.getDb().prepare(
      'SELECT config_json FROM work_queue WHERE plan_id = ?',
    ).get(plan.id)
    const config = JSON.parse(row.config_json)
    expect(config.decision).toBeDefined()
    expect(config.decision.chosen).toBeDefined()
    expect(config.decision.effective_floor).toBeDefined()
  })
})

describe('materialisePlan — approve_hold', () => {
  it('all rows scheduled, none queued', () => {
    insertProject('pH1')
    insertTask('h1', 'pH1')
    insertTask('h2', 'pH1')
    const { plan, result } = makeAndMaterialise('pH1', 'approve_hold', ['h1', 'h2'])
    expect(result.rows).toBe(2)
    const statuses = sqlite.getDb().prepare(
      'SELECT status FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all(plan.id).map((r: any) => r.status)
    expect(statuses.every((s: string) => s === 'scheduled')).toBe(true)
  })
})

// ─── Idempotency / double-click guard ─────────────────────────────────────

describe('materialisePlan — double-click guard', () => {
  it('second call returns already_materialised', () => {
    insertProject('pI1')
    insertTask('i1', 'pI1')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pI1',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    planMaterialiser.materialisePlan(plan, { action: 'approve_execute' })
    const second = planMaterialiser.materialisePlan(plan, { action: 'approve_execute' })
    expect(second.status).toBe('already_materialised')
    expect(second.rows).toBe(1)
    // Still only one row
    const n = sqlite.getDb().prepare(
      'SELECT COUNT(*) as n FROM work_queue WHERE plan_id = ?',
    ).get(plan.id).n
    expect(n).toBe(1)
  })
})

// ─── Empty plans ──────────────────────────────────────────────────────────

describe('materialisePlan — empty plans', () => {
  it('0 tasks → 0 rows + audit', () => {
    insertProject('pEmpty')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pEmpty',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    expect(plan.tasks).toHaveLength(0)
    const result = planMaterialiser.materialisePlan(plan, { action: 'approve_execute' })
    expect(result.rows).toBe(0)
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_MATERIALISED' AND entity_id = ?",
    ).get(plan.id)
    expect(audit).toBeDefined()
  })
})

// ─── Validation ───────────────────────────────────────────────────────────

describe('materialisePlan — validation', () => {
  it('throws when action is not approve_*', () => {
    expect(() => planMaterialiser.materialisePlan(
      { id: 'x', project_id: null, tasks: [] },
      { action: 'cancel' as any },
    )).toThrow(/approve_execute\|approve_hold/)
  })

  it('throws when plan has no id', () => {
    expect(() => planMaterialiser.materialisePlan(
      { project_id: null, tasks: [] } as any,
      { action: 'approve_execute' },
    )).toThrow(/plan\.id required/)
  })
})

// ─── next_run_at (scheduler-floor fix, post Gloworm overnight test) ──────

describe('materialisePlan — next_run_at', () => {
  it('uses scheduled_at as next_run_at when the task is scheduled', () => {
    insertProject('pNR1')
    insertTask('nr1', 'pNR1')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pNR1',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    const scheduledAt = '2099-01-01T10:00:00.000Z'
    plan.tasks[0].scheduled_at = scheduledAt
    planMaterialiser.materialisePlan(plan, { action: 'approve_execute' })
    const row = sqlite.getDb().prepare(
      'SELECT scheduled_at, next_run_at FROM work_queue WHERE plan_id = ?',
    ).get(plan.id)
    expect(row.scheduled_at).toBe(scheduledAt)
    expect(row.next_run_at).toBe(scheduledAt)
  })

  it('first row gets next_run_at=now in pipeline mode (no scheduled_at)', () => {
    insertProject('pNR2')
    insertTask('nr2a', 'pNR2')
    insertTask('nr2b', 'pNR2')
    const { plan } = makeAndMaterialise('pNR2', 'approve_execute', ['nr2a', 'nr2b'])
    const rows = sqlite.getDb().prepare(
      'SELECT plan_sequence, next_run_at FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all(plan.id)
    expect(rows[0].next_run_at).toBeTruthy()
    // Downstream pipeline-mode rows wait for cascade to promote them
    expect(rows[1].next_run_at).toBeNull()
  })

  it('approve_hold leaves next_run_at null when there is no schedule', () => {
    insertProject('pNR3')
    insertTask('nr3', 'pNR3')
    const { plan } = makeAndMaterialise('pNR3', 'approve_hold', ['nr3'])
    const row = sqlite.getDb().prepare(
      'SELECT status, next_run_at FROM work_queue WHERE plan_id = ?',
    ).get(plan.id)
    expect(row.status).toBe('scheduled')
    expect(row.next_run_at).toBeNull()
  })
})

// ─── Reject past scheduled_at (Gloworm bug 2 fix) ────────────────────────

describe('materialisePlan — rejects tasks scheduled in the past', () => {
  it('throws MATERIALISE_PAST_START when any task.scheduled_at is in the past', () => {
    insertProject('pPast')
    insertTask('past1', 'pPast')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pPast',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    // 1 hour in the past (past the 2-minute grace)
    plan.tasks[0].scheduled_at = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    try {
      planMaterialiser.materialisePlan(plan, { action: 'approve_execute' })
      throw new Error('expected materialisePlan to throw')
    } catch (err: any) {
      expect(err.code).toBe('MATERIALISE_PAST_START')
      expect(err.firstPastTask).toBe('past1')
    }
  })

  it('allows schedules within the 2-minute grace window', () => {
    insertProject('pGrace')
    insertTask('grace1', 'pGrace')
    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pGrace',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    // 30 seconds in the past — within grace
    plan.tasks[0].scheduled_at = new Date(Date.now() - 30_000).toISOString()
    const result = planMaterialiser.materialisePlan(plan, { action: 'approve_execute' })
    expect(result.rows).toBe(1)
  })
})

// ─── Audit ────────────────────────────────────────────────────────────────

describe('materialisePlan — audit', () => {
  it('writes PLAN_MATERIALISED with template-compatible metadata', () => {
    insertProject('pA')
    insertTask('a1', 'pA')
    insertTask('a2', 'pA')
    const { plan } = makeAndMaterialise('pA', 'approve_execute', ['a1', 'a2'])
    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PLAN_MATERIALISED' AND entity_id = ?",
    ).get(plan.id)
    expect(audit).toBeDefined()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.action).toBe('approve_execute')
    expect(meta.rows).toBe(2)
    // Keys required by notifications/templates.js plan.materialised
    expect(meta.job_count).toBe(2)
    expect(meta.start_at).toBeTruthy()
    expect(meta.plan_kind).toBe('completion')
  })
})
