/**
 * Gloworm 2.3 safety fixes — regression tests for three bugs exposed when
 * Paul scheduled all 7 tasks at fixed times with approval_mode='manual':
 *
 *   1. reviewDeliverable was NOT idempotent. CEO click + heartbeat
 *      auto-approve on the same deliverable re-parsed the spec, recreated
 *      downstream tasks, AND fired directAdvance a second time — moving
 *      spec→design→build in one approval.
 *
 *   2. Auto-advance didn't verify the approved task's stage matched the
 *      project's current stage. A late approval of a spec task after the
 *      project had already reached 'design' would still call directAdvance
 *      and push design→build.
 *
 *   3. Scheduler.tick dispatched plan-materialised work_queue rows purely
 *      on scheduled_at, ignoring the stage gate and the predecessor row's
 *      approval state. QA fired with design + build deliverables still
 *      pending_review.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let orchestrator: any
let schedulerModule: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-glow23-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  sqlite.getDb().pragma('foreign_keys = OFF')
  orchestrator = await import('../server/services/orchestratorService.js')
  schedulerModule = await import('../server/services/schedulerService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_deliverables').run()
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
})

function insertProject(id: string, stage = 'spec') {
  sqlite.getDb().prepare(
    `INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)`
  ).run(id, `Project ${id}`, stage)
}

function insertTask(id: string, projectId: string, stage: string, status = 'queued', extras: Record<string, any> = {}) {
  const base = {
    id, project_id: projectId,
    department_id: extras.department_id || 'engineering',
    title: extras.title || `Task ${id}`, stage, status,
    priority: 'medium', task_type: extras.task_type || 'feature',
  }
  const cols = Object.keys(base)
  sqlite.getDb().prepare(
    `INSERT INTO tasks (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
  ).run(...Object.values(base))
}

function insertDeliverable(id: string, taskId: string, projectId: string, status = 'pending_review') {
  sqlite.getDb().prepare(`
    INSERT INTO task_deliverables (id, task_id, project_id, status, content, created_at)
    VALUES (?, ?, ?, ?, '', datetime('now'))
  `).run(id, taskId, projectId, status)
}

function insertWq(id: string, projectId: string, taskId: string, planId: string, seq: number, status = 'scheduled') {
  sqlite.getDb().prepare(`
    INSERT INTO work_queue (id, type, project_id, task_id, title, status, schedule_type, plan_id, plan_sequence, estimated_duration_min, created_at, updated_at)
    VALUES (?, 'task', ?, ?, ?, ?, 'once', ?, ?, 15, datetime('now'), datetime('now'))
  `).run(id, projectId, taskId, `WQ ${id}`, status, planId, seq)
}

// ─── Fix #1: reviewDeliverable idempotency ──────────────────────────────

describe('reviewDeliverable — idempotent on repeat approvals', () => {
  it('second approval of an already-approved deliverable is a no-op', () => {
    insertProject('p1', 'spec')
    insertTask('t1', 'p1', 'spec', 'review', { department_id: 'product' })
    insertDeliverable('d1', 't1', 'p1', 'pending_review')

    // First approve
    orchestrator.reviewDeliverable('d1', 'approved', 'first')
    const auditsAfterFirst = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'TASK_COMPLETED' AND entity_id = 't1'"
    ).get() as any
    expect(auditsAfterFirst.n).toBe(1)

    // Second approve on the same deliverable — must be a no-op
    orchestrator.reviewDeliverable('d1', 'approved', 'second (duplicate)')
    const auditsAfterSecond = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'TASK_COMPLETED' AND entity_id = 't1'"
    ).get() as any
    expect(auditsAfterSecond.n).toBe(1)
    const dupApprovals = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'DELIVERABLE_APPROVED' AND entity_id = 'd1'"
    ).get() as any
    expect(dupApprovals.n).toBe(1)
  })
})

// ─── Fix #2: auto-advance verifies stage match ──────────────────────────

describe('reviewDeliverable — auto-advance guards on stage mismatch', () => {
  it('does not advance when task.stage != project.stage (late approval)', () => {
    insertProject('p2', 'build') // project already at build
    insertTask('tlate', 'p2', 'spec', 'review') // late spec-stage approval
    insertDeliverable('dlate', 'tlate', 'p2', 'pending_review')
    orchestrator.reviewDeliverable('dlate', 'approved')

    const advances = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE event_type = 'AUTO_ADVANCED' AND project_id = 'p2'"
    ).get() as any
    expect(advances.n).toBe(0)
    const project = sqlite.getDb().prepare("SELECT stage FROM projects WHERE id = 'p2'").get() as any
    expect(project.stage).toBe('build')
  })
})

// ─── Fix #3: scheduler plan-gate ────────────────────────────────────────

describe('scheduler plan-gate — checkPlanGate', () => {
  const getCheck = () => schedulerModule.__test__?.checkPlanGate

  it('defers when project.stage is behind task.stage', () => {
    const checkPlanGate = getCheck()
    expect(checkPlanGate).toBeDefined()
    insertProject('p3', 'spec')
    insertTask('tbuild', 'p3', 'build', 'queued')
    const row = {
      id: 'wq-behind', type: 'task', project_id: 'p3', task_id: 'tbuild',
      title: 'Ahead of gate', plan_id: 'pl-1', plan_sequence: 0, error: null,
    }
    const res = checkPlanGate(row)
    expect(res).not.toBeNull()
    expect(res.reason).toMatch(/stage_gate_not_open/)
    expect(res.deferable).toBe(true)
  })

  it('cancels when project.stage is ahead of task.stage (stale row)', () => {
    const checkPlanGate = getCheck()
    insertProject('p4', 'launch')
    insertTask('tstale', 'p4', 'design', 'queued')
    const row = {
      id: 'wq-stale', type: 'task', project_id: 'p4', task_id: 'tstale',
      title: 'Stale', plan_id: 'pl-2', plan_sequence: 0, error: null,
    }
    const res = checkPlanGate(row)
    expect(res).not.toBeNull()
    expect(res.reason).toMatch(/stage_already_past/)
    expect(res.deferable).toBe(false)
  })

  it('allows when stages match and this is the first plan row', () => {
    const checkPlanGate = getCheck()
    insertProject('p5', 'build')
    insertTask('tgo', 'p5', 'build', 'queued')
    const row = {
      id: 'wq-go', type: 'task', project_id: 'p5', task_id: 'tgo',
      title: 'Ready', plan_id: 'pl-3', plan_sequence: 0, error: null,
    }
    expect(checkPlanGate(row)).toBeNull()
  })

  it('defers when predecessor plan row is not completed', () => {
    const checkPlanGate = getCheck()
    insertProject('p6', 'build')
    insertTask('ta', 'p6', 'build', 'in_progress')
    insertTask('tb', 'p6', 'build', 'queued')
    insertWq('wq-a', 'p6', 'ta', 'pl-4', 0, 'running')
    const rowB = {
      id: 'wq-b', type: 'task', project_id: 'p6', task_id: 'tb',
      title: 'Dependent', plan_id: 'pl-4', plan_sequence: 1, error: null,
    }
    const res = checkPlanGate(rowB)
    expect(res).not.toBeNull()
    expect(res.reason).toMatch(/predecessor_not_completed/)
  })

  it('defers when predecessor task deliverable is not approved (task.status != done)', () => {
    const checkPlanGate = getCheck()
    insertProject('p7', 'build')
    insertTask('ta', 'p7', 'build', 'review') // completed but waiting for approval
    insertTask('tb', 'p7', 'build', 'queued')
    insertWq('wq-a', 'p7', 'ta', 'pl-5', 0, 'completed')
    const rowB = {
      id: 'wq-b', type: 'task', project_id: 'p7', task_id: 'tb',
      title: 'Dependent', plan_id: 'pl-5', plan_sequence: 1, error: null,
    }
    const res = checkPlanGate(rowB)
    expect(res).not.toBeNull()
    expect(res.reason).toMatch(/predecessor_deliverable_not_approved/)
  })

  it('allows when predecessor task is done', () => {
    const checkPlanGate = getCheck()
    insertProject('p8', 'build')
    insertTask('ta', 'p8', 'build', 'done')
    insertTask('tb', 'p8', 'build', 'queued')
    insertWq('wq-a', 'p8', 'ta', 'pl-6', 0, 'completed')
    const rowB = {
      id: 'wq-b', type: 'task', project_id: 'p8', task_id: 'tb',
      title: 'Ready', plan_id: 'pl-6', plan_sequence: 1, error: null,
    }
    expect(checkPlanGate(rowB)).toBeNull()
  })
})
