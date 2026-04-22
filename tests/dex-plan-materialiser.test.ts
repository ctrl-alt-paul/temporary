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

// ─── Dedup + re-home ──────────────────────────────────────────────────────

function seedLiveWorkQueueRow(
  id: string,
  projectId: string,
  taskId: string,
  opts: { status?: string; plan_id?: string | null; plan_sequence?: number | null } = {},
) {
  const db = sqlite.getDb()
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO work_queue (
      id, type, project_id, task_id, title,
      priority, status, schedule_type, timezone,
      estimated_duration_min, plan_id, plan_sequence, depends_on_job_id,
      created_at, updated_at, created_by
    ) VALUES (
      ?, 'task', ?, ?, ?,
      'medium', ?, 'once', 'Australia/Brisbane',
      30, ?, ?, NULL,
      ?, ?, 'ceo'
    )
  `).run(
    id,
    projectId,
    taskId,
    `Seeded row for ${taskId}`,
    opts.status ?? 'queued',
    opts.plan_id ?? 'old-plan',
    opts.plan_sequence ?? 0,
    now,
    now,
  )
}

describe('materialisePlan — dedup + re-home', () => {
  it('reuses a live queued row and re-homes it into the new plan', () => {
    insertProject('pR1')
    insertTask('r1', 'pR1')
    seedLiveWorkQueueRow('seed-r1', 'pR1', 'r1', { status: 'queued', plan_id: 'old-plan', plan_sequence: 3 })

    const { plan, result } = makeAndMaterialise('pR1', 'approve_execute', ['r1'])
    expect(result.rows).toBe(1)
    expect(result.work_queue_ids).toEqual(['seed-r1'])

    // No new row was inserted — the total count for this task is still 1
    const countForTask = sqlite.getDb().prepare(
      'SELECT COUNT(*) AS n FROM work_queue WHERE task_id = ?',
    ).get('r1').n
    expect(countForTask).toBe(1)

    // Re-home: row now carries the new plan_id / plan_sequence / depends_on_job_id
    const reused = sqlite.getDb().prepare(
      'SELECT plan_id, plan_sequence, depends_on_job_id FROM work_queue WHERE id = ?',
    ).get('seed-r1')
    expect(reused.plan_id).toBe(plan.id)
    expect(reused.plan_sequence).toBe(0)
    expect(reused.depends_on_job_id).toBeNull()

    // Audit metadata flags the reuse
    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'PLAN_MATERIALISED' AND entity_id = ?",
    ).get(plan.id)
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.rows_inserted).toBe(0)
    expect(meta.rows_reused).toBe(1)
    expect(meta.rows).toBe(1)
    expect(meta.job_count).toBe(1)
  })

  it('mixed new + reused: chain threads through the reused row id', () => {
    insertProject('pR2')
    insertTask('r2a', 'pR2')
    insertTask('r2b', 'pR2')
    seedLiveWorkQueueRow('seed-r2a', 'pR2', 'r2a', { status: 'scheduled' })

    const { plan, result } = makeAndMaterialise('pR2', 'approve_execute', ['r2a', 'r2b'])
    expect(result.rows).toBe(2)
    expect(result.work_queue_ids[0]).toBe('seed-r2a')
    expect(result.work_queue_ids[1]).not.toBe('seed-r2a')

    // Both rows now carry the new plan_id
    const rows = sqlite.getDb().prepare(
      'SELECT id, plan_id, plan_sequence, depends_on_job_id FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all(plan.id)
    expect(rows.map((r: any) => r.id)).toEqual(['seed-r2a', result.work_queue_ids[1]])
    expect(rows[0].depends_on_job_id).toBeNull()
    // Crucially: r2b's depends_on_job_id points to the REUSED id, not a fresh uuid
    expect(rows[1].depends_on_job_id).toBe('seed-r2a')

    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'PLAN_MATERIALISED' AND entity_id = ?",
    ).get(plan.id)
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.rows_inserted).toBe(1)
    expect(meta.rows_reused).toBe(1)
  })

  it('cancelled / failed rows do NOT block a new insert', () => {
    insertProject('pR3')
    insertTask('r3', 'pR3')
    seedLiveWorkQueueRow('seed-r3-failed', 'pR3', 'r3', { status: 'failed' })
    seedLiveWorkQueueRow('seed-r3-cancelled', 'pR3', 'r3', { status: 'cancelled' })

    const { plan, result } = makeAndMaterialise('pR3', 'approve_execute', ['r3'])
    expect(result.rows).toBe(1)
    expect(result.work_queue_ids[0]).not.toBe('seed-r3-failed')
    expect(result.work_queue_ids[0]).not.toBe('seed-r3-cancelled')

    // Three rows total for r3 (failed + cancelled + new)
    const countForTask = sqlite.getDb().prepare(
      'SELECT COUNT(*) AS n FROM work_queue WHERE task_id = ?',
    ).get('r3').n
    expect(countForTask).toBe(3)

    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'PLAN_MATERIALISED' AND entity_id = ?",
    ).get(plan.id)
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.rows_inserted).toBe(1)
    expect(meta.rows_reused).toBe(0)
  })

  it('completed row is reusable — downstream deps thread through it', () => {
    // Race: predecessor completed in a prior plan; replan proposes it again
    // alongside a new downstream task. Reusing the completed row keeps the
    // downstream dep pointing at a legitimate finished predecessor rather
    // than creating a new row that would then fail the startTask guard.
    insertProject('pR4')
    insertTask('r4a', 'pR4')
    insertTask('r4b', 'pR4')
    seedLiveWorkQueueRow('seed-r4a', 'pR4', 'r4a', { status: 'completed' })

    const { result } = makeAndMaterialise('pR4', 'approve_execute', ['r4a', 'r4b'])
    expect(result.rows).toBe(2)
    expect(result.work_queue_ids[0]).toBe('seed-r4a')

    const r4bRow = sqlite.getDb().prepare(
      'SELECT depends_on_job_id FROM work_queue WHERE id = ?',
    ).get(result.work_queue_ids[1])
    expect(r4bRow.depends_on_job_id).toBe('seed-r4a')
  })
})
