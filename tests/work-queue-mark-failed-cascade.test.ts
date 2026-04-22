/**
 * Phase 3b — workQueueService.markFailed cascade tests.
 *
 * Locks the behaviour that real task failures (LLM outage, task-runner
 * crash, network error) pause downstream rows via `paused_upstream_failed`
 * instead of letting them sit invisible to the scheduler forever.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let workQueueService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phase3b-markfailed-cascade-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  workQueueService = await import('../server/services/workQueueService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(async () => {
  // Drain any lingering async notification-dispatch chains from the prior
  // test before wiping tables. logAudit calls notificationDispatcher via
  // `import().then()` which may fire AFTER the test body ends; deleting
  // audit_log underneath it would trip FK constraints on inserts into
  // notifications.
  await new Promise(r => setTimeout(r, 60))
  const db = sqlite.getDb()
  try { db.prepare('DELETE FROM notifications').run() } catch { /* optional */ }
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
})

function seedProject(id: string) {
  sqlite.getDb().prepare("INSERT INTO projects (id, name, stage) VALUES (?, ?, 'build')").run(id, `Project ${id}`)
}

function seedTask(id: string, projectId: string) {
  sqlite.getDb().prepare(
    "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, ?, 'engineering', ?, 'build', 'in_progress', 'medium', 'feature')",
  ).run(id, projectId, `Task ${id}`)
}

function seedRow(id: string, projectId: string, taskId: string | null, planId: string | null, planSeq: number | null, status: string) {
  const now = new Date().toISOString()
  sqlite.getDb().prepare(`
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
  `).run(id, projectId, taskId, `Row ${id}`, status, planId, planSeq, now, now)
}

function countAudit(eventType: string, projectId: string): number {
  return sqlite.getDb().prepare(
    'SELECT COUNT(*) AS n FROM audit_log WHERE event_type = ? AND project_id = ?',
  ).get(eventType, projectId).n
}

async function drainLazyImports() {
  // markFailed's chainFailureService call is behind a dynamic `import()`
  // promise chain. The first call in a test run needs time for module
  // resolution; a plain setImmediate yield isn't enough. 50ms is generous
  // for the import + emit to complete.
  await new Promise(r => setTimeout(r, 50))
}

describe('markFailed — plan cascade', () => {
  it('flips all downstream queued/scheduled rows to paused_upstream_failed', async () => {
    seedProject('pC1')
    seedTask('t0', 'pC1'); seedTask('t1', 'pC1'); seedTask('t2', 'pC1'); seedTask('t3', 'pC1')
    seedRow('r0', 'pC1', 't0', 'plan-a', 0, 'scheduled')
    seedRow('r1', 'pC1', 't1', 'plan-a', 1, 'scheduled')
    seedRow('r2', 'pC1', 't2', 'plan-a', 2, 'scheduled')
    seedRow('r3', 'pC1', 't3', 'plan-a', 3, 'queued')

    workQueueService.markFailed('r0', 'boom')
    await drainLazyImports()

    const statuses = sqlite.getDb().prepare(
      'SELECT id, status FROM work_queue WHERE plan_id = ? ORDER BY plan_sequence',
    ).all('plan-a')
    expect(statuses.map((r: any) => r.status)).toEqual(['failed', 'paused_upstream_failed', 'paused_upstream_failed', 'paused_upstream_failed'])
    expect(countAudit('PLAN_CHAIN_PAUSED', 'pC1')).toBe(1)
  })

  it('only pauses rows within the same plan_id', async () => {
    seedProject('pC2')
    seedTask('ta0', 'pC2'); seedTask('ta1', 'pC2')
    seedTask('tb0', 'pC2'); seedTask('tb1', 'pC2')
    seedRow('a0', 'pC2', 'ta0', 'plan-a', 0, 'scheduled')
    seedRow('a1', 'pC2', 'ta1', 'plan-a', 1, 'scheduled')
    seedRow('b0', 'pC2', 'tb0', 'plan-b', 0, 'scheduled')
    seedRow('b1', 'pC2', 'tb1', 'plan-b', 1, 'scheduled')

    workQueueService.markFailed('a0', 'boom')
    await drainLazyImports()

    const byPlan = sqlite.getDb().prepare(
      "SELECT plan_id, status FROM work_queue WHERE project_id = 'pC2' ORDER BY plan_id, plan_sequence",
    ).all()
    const planA = byPlan.filter((r: any) => r.plan_id === 'plan-a').map((r: any) => r.status)
    const planB = byPlan.filter((r: any) => r.plan_id === 'plan-b').map((r: any) => r.status)
    expect(planA).toEqual(['failed', 'paused_upstream_failed'])
    expect(planB).toEqual(['scheduled', 'scheduled'])
  })

  it('only pauses rows with plan_sequence > trigger', async () => {
    seedProject('pC3')
    for (const i of [0, 1, 2, 3]) {
      seedTask(`t${i}`, 'pC3')
      seedRow(`r${i}`, 'pC3', `t${i}`, 'plan-c', i, 'scheduled')
    }
    workQueueService.markFailed('r2', 'mid failure')
    await drainLazyImports()

    const statuses = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE plan_id = 'plan-c' ORDER BY plan_sequence",
    ).all().map((r: any) => r.status)
    expect(statuses).toEqual(['scheduled', 'scheduled', 'failed', 'paused_upstream_failed'])
  })

  it('no-op when the failed row has no plan_id', async () => {
    seedProject('pC4')
    seedTask('tFree', 'pC4')
    seedRow('rFree', 'pC4', 'tFree', null, null, 'scheduled')

    workQueueService.markFailed('rFree', 'freestanding fail')
    await drainLazyImports()

    const row = sqlite.getDb().prepare("SELECT status FROM work_queue WHERE id = 'rFree'").get()
    expect(row.status).toBe('failed')
    expect(countAudit('PLAN_CHAIN_PAUSED', 'pC4')).toBe(0)
  })

  it('does not touch running rows downstream', async () => {
    seedProject('pC5')
    seedTask('t0', 'pC5'); seedTask('t1', 'pC5'); seedTask('t2', 'pC5')
    seedRow('r0', 'pC5', 't0', 'plan-e', 0, 'scheduled')
    seedRow('r1', 'pC5', 't1', 'plan-e', 1, 'running')
    seedRow('r2', 'pC5', 't2', 'plan-e', 2, 'scheduled')

    workQueueService.markFailed('r0', 'boom')
    await drainLazyImports()

    const statuses = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE plan_id = 'plan-e' ORDER BY plan_sequence",
    ).all().map((r: any) => r.status)
    expect(statuses).toEqual(['failed', 'running', 'paused_upstream_failed'])
  })

  it('last-task failure still emits PLAN_CHAIN_PAUSED', async () => {
    seedProject('pC6')
    seedTask('tSingle', 'pC6')
    seedRow('rSingle', 'pC6', 'tSingle', 'plan-single', 0, 'scheduled')

    workQueueService.markFailed('rSingle', 'last row fail')
    await drainLazyImports()

    expect(countAudit('PLAN_CHAIN_PAUSED', 'pC6')).toBe(1)
    const meta = JSON.parse(
      sqlite.getDb().prepare(
        "SELECT metadata_json FROM audit_log WHERE event_type = 'PLAN_CHAIN_PAUSED' AND project_id = 'pC6'",
      ).get().metadata_json,
    )
    expect(meta.paused_count).toBe(0)
  })
})
