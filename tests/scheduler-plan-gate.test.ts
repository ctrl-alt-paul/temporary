/**
 * Slice L1 — checkPlanGate retry-drift fix (concern #002).
 *
 * Before the fix: checkPlanGate read prev.wq_status and deferred every
 * downstream plan row forever if a predecessor's work_queue.status was
 * stuck at 'failed' (e.g. after a retry recovered via an out-of-band path).
 *
 * After the fix: checkPlanGate trusts prev.t_status (tasks.status is the
 * canonical completion signal). A predecessor whose task is 'done' no
 * longer defers downstream dispatch, even if wq_status='failed'.
 *
 * Also covers workQueueService.syncFailedRowsForTask — the hygiene sync
 * called from dispatch.executeJob on task-job success.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let schedulerModule: any
let workQueueService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'slice-l1-plangate-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  sqlite.getDb().pragma('foreign_keys = OFF')
  schedulerModule = await import('../server/services/schedulerService.js')
  workQueueService = await import('../server/services/workQueueService.js')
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

function insertProject(id: string, stage = 'build') {
  sqlite.getDb().prepare(
    `INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)`,
  ).run(id, `Project ${id}`, stage)
}

function insertTask(id: string, projectId: string, stage: string, status = 'queued') {
  sqlite.getDb().prepare(
    `INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
     VALUES (?, ?, 'engineering', ?, ?, ?, 'medium', 'feature')`,
  ).run(id, projectId, `Task ${id}`, stage, status)
}

function insertWq(id: string, projectId: string, taskId: string | null, planId: string, seq: number, status = 'scheduled') {
  sqlite.getDb().prepare(
    `INSERT INTO work_queue (id, type, project_id, task_id, title, status, schedule_type, plan_id, plan_sequence, estimated_duration_min, created_at, updated_at)
     VALUES (?, 'task', ?, ?, ?, ?, 'once', ?, ?, 15, datetime('now'), datetime('now'))`,
  ).run(id, projectId, taskId, `WQ ${id}`, status, planId, seq)
}

// ─── checkPlanGate behaviour — concern #002 fix ─────────────────────────

describe('checkPlanGate — concern #002 retry-drift fix', () => {
  const getCheck = () => schedulerModule.__test__?.checkPlanGate

  it('allows downstream dispatch when predecessor task is done even if wq.status stayed at "failed" (retry recovered)', () => {
    const checkPlanGate = getCheck()
    expect(checkPlanGate).toBeDefined()
    insertProject('p-retry', 'build')
    insertTask('prev-done', 'p-retry', 'build', 'done')   // tasks.status = done (truth)
    insertTask('next-task', 'p-retry', 'build', 'queued')
    insertWq('wq-prev', 'p-retry', 'prev-done', 'pl-retry', 0, 'failed') // work_queue stuck on fail
    const nextRow = {
      id: 'wq-next', type: 'task', project_id: 'p-retry', task_id: 'next-task',
      title: 'Downstream', plan_id: 'pl-retry', plan_sequence: 1, error: null,
    }
    expect(checkPlanGate(nextRow)).toBeNull()
  })

  it('defers downstream dispatch when predecessor task genuinely failed (t.status=blocked)', () => {
    const checkPlanGate = getCheck()
    insertProject('p-fail', 'build')
    insertTask('prev-blocked', 'p-fail', 'build', 'blocked')
    insertTask('next-task', 'p-fail', 'build', 'queued')
    insertWq('wq-prev', 'p-fail', 'prev-blocked', 'pl-fail', 0, 'failed')
    const nextRow = {
      id: 'wq-next', type: 'task', project_id: 'p-fail', task_id: 'next-task',
      title: 'Downstream', plan_id: 'pl-fail', plan_sequence: 1, error: null,
    }
    const res = checkPlanGate(nextRow)
    expect(res).not.toBeNull()
    expect(res.reason).toMatch(/predecessor_not_completed.*blocked/)
    expect(res.deferable).toBe(true)
  })

  it('allows normal sequence (predecessor completed and done)', () => {
    const checkPlanGate = getCheck()
    insertProject('p-ok', 'build')
    insertTask('prev-ok', 'p-ok', 'build', 'done')
    insertTask('next-task', 'p-ok', 'build', 'queued')
    insertWq('wq-prev', 'p-ok', 'prev-ok', 'pl-ok', 0, 'completed')
    const nextRow = {
      id: 'wq-next', type: 'task', project_id: 'p-ok', task_id: 'next-task',
      title: 'Downstream', plan_id: 'pl-ok', plan_sequence: 1, error: null,
    }
    expect(checkPlanGate(nextRow)).toBeNull()
  })

  it('defers when predecessor task is still in progress', () => {
    const checkPlanGate = getCheck()
    insertProject('p-wip', 'build')
    insertTask('prev-wip', 'p-wip', 'build', 'in_progress')
    insertTask('next-task', 'p-wip', 'build', 'queued')
    insertWq('wq-prev', 'p-wip', 'prev-wip', 'pl-wip', 0, 'running')
    const nextRow = {
      id: 'wq-next', type: 'task', project_id: 'p-wip', task_id: 'next-task',
      title: 'Downstream', plan_id: 'pl-wip', plan_sequence: 1, error: null,
    }
    const res = checkPlanGate(nextRow)
    expect(res).not.toBeNull()
    expect(res.reason).toMatch(/predecessor_not_completed.*in_progress/)
  })

  it('falls back to wq_status when predecessor row has no linked task (defensive)', () => {
    const checkPlanGate = getCheck()
    insertProject('p-notask', 'build')
    insertTask('next-task', 'p-notask', 'build', 'queued')
    // predecessor wq row with task_id=null: fall back to wq_status check
    insertWq('wq-prev', 'p-notask', null, 'pl-notask', 0, 'completed')
    const nextRow = {
      id: 'wq-next', type: 'task', project_id: 'p-notask', task_id: 'next-task',
      title: 'Downstream', plan_id: 'pl-notask', plan_sequence: 1, error: null,
    }
    expect(checkPlanGate(nextRow)).toBeNull()
  })
})

// ─── L5: qa_fix_of allows dispatch past project.stage ────────────────────

describe('checkPlanGate — L5 QA-fix task override', () => {
  const getCheck = () => schedulerModule.__test__?.checkPlanGate

  it("task with qa_fix_of at earlier stage than project.stage → allowed (returns null)", () => {
    const checkPlanGate = getCheck()
    insertProject('p-qafix', 'test')
    // QA task at test stage (parent)
    insertTask('qa-orig', 'p-qafix', 'test', 'done')
    // Fix task at build stage — earlier than project.stage='test'
    sqlite.getDb().prepare(
      `INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type, qa_fix_of)
       VALUES ('fix1', 'p-qafix', 'engineering', 'Fix task', 'build', 'queued', 'medium', 'feature', 'qa-orig')`,
    ).run()
    const fixRow = {
      id: 'wq-fix1', type: 'task', project_id: 'p-qafix', task_id: 'fix1',
      title: 'Fix', plan_id: 'pl-qa', plan_sequence: 0, error: null,
    }
    expect(checkPlanGate(fixRow)).toBeNull()
  })

  it("task WITHOUT qa_fix_of at earlier stage → still blocked with stage_already_past", () => {
    const checkPlanGate = getCheck()
    insertProject('p-normal', 'test')
    insertTask('stale-build', 'p-normal', 'build', 'queued')
    const row = {
      id: 'wq-stale', type: 'task', project_id: 'p-normal', task_id: 'stale-build',
      title: 'Stale', plan_id: 'pl-normal', plan_sequence: 0, error: null,
    }
    const res = checkPlanGate(row)
    expect(res).not.toBeNull()
    expect(res.reason).toMatch(/stage_already_past/)
    expect(res.deferable).toBe(false)
  })
})

// ─── workQueueService.syncFailedRowsForTask ──────────────────────────────

describe('workQueueService.syncFailedRowsForTask', () => {
  it('flips stale failed rows for the task to completed, excluding the caller', () => {
    insertProject('p-sync', 'build')
    insertTask('t-sync', 'p-sync', 'build', 'done')
    insertWq('wq-stale', 'p-sync', 't-sync', 'pl-sync', 0, 'failed')
    insertWq('wq-current', 'p-sync', 't-sync', 'pl-sync', 0, 'completed')

    const changed = workQueueService.syncFailedRowsForTask('t-sync', 'wq-current')
    expect(changed).toBe(1)

    const stale = sqlite.getDb().prepare("SELECT status FROM work_queue WHERE id = 'wq-stale'").get() as any
    const current = sqlite.getDb().prepare("SELECT status FROM work_queue WHERE id = 'wq-current'").get() as any
    expect(stale.status).toBe('completed')
    expect(current.status).toBe('completed') // untouched — already complete
  })

  it('is a no-op when there are no stale failed rows', () => {
    insertProject('p-noop', 'build')
    insertTask('t-noop', 'p-noop', 'build', 'done')
    insertWq('wq-only', 'p-noop', 't-noop', 'pl-noop', 0, 'completed')
    const changed = workQueueService.syncFailedRowsForTask('t-noop', 'wq-only')
    expect(changed).toBe(0)
  })

  it('returns 0 for a null/empty taskId', () => {
    expect(workQueueService.syncFailedRowsForTask(null as any, 'wq-x')).toBe(0)
    expect(workQueueService.syncFailedRowsForTask('', 'wq-x')).toBe(0)
  })
})
