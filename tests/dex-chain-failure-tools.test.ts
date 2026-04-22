/**
 * Phase 3b — CEO tools for resolving chain-paused state.
 *
 * Covers retry_failed_task (as-is + with overrides + rejects invalid
 * combos), skip_failed_task (flips tasks.status to 'done' so planGate
 * unblocks downstream), and cancel_plan's new paused_upstream_failed
 * status inclusion.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let chainFailureService: any
let planControl: any
let planGate: any
let agentConfigService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phase3b-chain-tools-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  agentConfigService = await import('../server/services/agentConfigService.js')
  agentConfigService.loadAll()
  chainFailureService = await import('../server/services/dex/chainFailureService.js')
  planControl = await import('../server/services/dex/planControlService.js')
  planGate = await import('../server/services/scheduler/planGate.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(async () => {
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

function seedTask(id: string, projectId: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base = {
    id,
    project_id: projectId,
    department_id: 'engineering',
    title: `Task ${id}`,
    stage: 'build',
    status: 'in_progress',
    priority: 'medium',
    task_type: 'feature',
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO tasks (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function seedRow(id: string, projectId: string, taskId: string | null, planId: string | null, planSeq: number | null, status: string, extras: Record<string, any> = {}) {
  const now = new Date().toISOString()
  const base = {
    id,
    type: 'task',
    project_id: projectId,
    task_id: taskId,
    title: `Row ${id}`,
    priority: 'medium',
    status,
    schedule_type: 'once',
    timezone: 'Australia/Brisbane',
    estimated_duration_min: 30,
    plan_id: planId,
    plan_sequence: planSeq,
    depends_on_job_id: null,
    created_at: now,
    updated_at: now,
    created_by: 'ceo',
    ...extras,
  }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  sqlite.getDb().prepare(`INSERT INTO work_queue (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function countAudit(eventType: string, projectId: string): number {
  return sqlite.getDb().prepare(
    'SELECT COUNT(*) AS n FROM audit_log WHERE event_type = ? AND project_id = ?',
  ).get(eventType, projectId).n
}

// ─── retry_failed_task ───────────────────────────────────────────────────

describe('retry_failed_task — as-is', () => {
  it('resets task to queued, inserts new work_queue row with retry_count=max_retries, resumes downstream', () => {
    seedProject('pR1')
    seedTask('tR1', 'pR1', { status: 'in_progress', engine_override: 'openclaw', model_override: 'gpt-5.4' })
    seedRow('wqFailed', 'pR1', 'tR1', 'plan-r1', 0, 'failed', { error: 'gateway died', max_retries: 3, retry_count: 3 })
    seedRow('wqDown1', 'pR1', null, 'plan-r1', 1, 'paused_upstream_failed')
    seedRow('wqDown2', 'pR1', null, 'plan-r1', 2, 'paused_upstream_failed')

    const result = chainFailureService.retryFailedTask('tR1', { actor: 'ceo' })
    expect(result.status).toBe('retry_requested')
    expect(result.resumed_downstream).toBe(2)

    // tasks.status reset so startTask's guard accepts dispatch
    const task = sqlite.getDb().prepare('SELECT status, status_reason, completed_at, validation_attempts FROM tasks WHERE id = ?').get('tR1')
    expect(task.status).toBe('queued')
    expect(task.status_reason).toBeNull()
    expect(task.completed_at).toBeNull()
    expect(task.validation_attempts).toBe(0)

    // New work_queue row with retry_count at max
    const newRow = sqlite.getDb().prepare('SELECT * FROM work_queue WHERE id = ?').get(result.new_work_queue_id)
    expect(newRow).toBeDefined()
    expect(newRow.status).toBe('queued')
    expect(newRow.retry_count).toBe(newRow.max_retries)
    expect(newRow.task_id).toBe('tR1')
    expect(newRow.plan_id).toBe('plan-r1')
    expect(newRow.plan_sequence).toBe(0)

    // Downstream resumed
    const downstream = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE id IN ('wqDown1', 'wqDown2') ORDER BY id",
    ).all().map((r: any) => r.status)
    expect(downstream).toEqual(['scheduled', 'scheduled'])

    // Audit
    expect(countAudit('TASK_RETRY_REQUESTED', 'pR1')).toBe(1)
    const meta = JSON.parse(sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'TASK_RETRY_REQUESTED' AND project_id = 'pR1'",
    ).get().metadata_json)
    expect(meta.chose_overrides).toBeNull()
    expect(meta.prev_error).toBe('gateway died')
    expect(meta.resumed_downstream).toBe(2)
  })
})

describe('retry_failed_task — with overrides', () => {
  it('writes engine_override + model_override on the task and audit reflects choice', () => {
    seedProject('pR2')
    // 'engineering' maps to stride in specialistMap. Filter to entries
    // that have both engine AND model set — the retryFailedTask validation
    // requires both to be provided together.
    const ladder = (agentConfigService.getTiers('stride') || []).filter((e: any) => e.engine && e.model)
    expect(ladder.length).toBeGreaterThanOrEqual(2) // need at least 2 to pick a different one

    // Seed the task pinned to the FIRST fully-specified ladder entry, then retry with the SECOND.
    const current = ladder[0]
    const alternative = ladder.find((e: any) => !(e.engine === current.engine && e.model === current.model))
    expect(alternative).toBeDefined()

    seedTask('tR2', 'pR2', { status: 'in_progress', engine_override: current.engine, model_override: current.model })
    seedRow('wqFailed', 'pR2', 'tR2', 'plan-r2', 0, 'failed', { max_retries: 3, retry_count: 3 })

    chainFailureService.retryFailedTask('tR2', {
      engine: alternative.engine,
      model: alternative.model,
      actor: 'ceo',
    })

    const task = sqlite.getDb().prepare('SELECT engine_override, model_override FROM tasks WHERE id = ?').get('tR2')
    expect(task.engine_override).toBe(alternative.engine)
    expect(task.model_override).toBe(alternative.model)

    const meta = JSON.parse(sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'TASK_RETRY_REQUESTED' AND project_id = 'pR2'",
    ).get().metadata_json)
    expect(meta.chose_overrides).toEqual({ engine: alternative.engine, model: alternative.model })
  })
})

describe('retry_failed_task — validation', () => {
  it('rejects an engine/model combo not in the role ladder', () => {
    seedProject('pR3')
    seedTask('tR3', 'pR3', { status: 'in_progress' })
    seedRow('wqFailed', 'pR3', 'tR3', 'plan-r3', 0, 'failed')

    expect(() => chainFailureService.retryFailedTask('tR3', {
      engine: 'nonexistent-engine',
      model: 'nonexistent-model',
    })).toThrow(/invalid engine\/model combo/)

    // No new work_queue row created
    const count = sqlite.getDb().prepare("SELECT COUNT(*) AS n FROM work_queue WHERE task_id = 'tR3'").get().n
    expect(count).toBe(1) // only the original failed row
  })
})

// ─── skip_failed_task ────────────────────────────────────────────────────

describe('skip_failed_task — unblocks plan gate', () => {
  it('flips tasks.status to done with reason + resumes downstream + planGate passes', () => {
    seedProject('pS1')
    seedTask('tS1Failed', 'pS1', { status: 'in_progress' })
    seedTask('tS1Next', 'pS1', { status: 'queued' })
    seedRow('wqFailed', 'pS1', 'tS1Failed', 'plan-s1', 0, 'failed', { error: 'exhausted retries' })
    seedRow('wqNext', 'pS1', 'tS1Next', 'plan-s1', 1, 'paused_upstream_failed')

    const result = chainFailureService.skipFailedTask('tS1Failed', { rationale: 'LLM was flaky', actor: 'ceo' })
    expect(result.status).toBe('skipped')
    expect(result.resumed_downstream).toBe(1)

    // Task flipped to done with reason
    const task = sqlite.getDb().prepare('SELECT status, status_reason, completed_at FROM tasks WHERE id = ?').get('tS1Failed')
    expect(task.status).toBe('done')
    expect(task.status_reason).toBe('skipped_after_failure: LLM was flaky')
    expect(task.completed_at).toBeTruthy()

    // Downstream row resumed to scheduled
    const nextStatus = sqlite.getDb().prepare("SELECT status FROM work_queue WHERE id = 'wqNext'").get().status
    expect(nextStatus).toBe('scheduled')

    // planGate returns null when the gate is OPEN (dispatch-ready). The
    // critical assertion: predecessor-not-done is no longer the blocker.
    // Project stage and task stage need to match for the gate to pass, so
    // we set both to 'build' (task was seeded at 'build'; project default
    // is 'build' too).
    const nextRow = sqlite.getDb().prepare('SELECT * FROM work_queue WHERE id = ?').get('wqNext')
    const gate = planGate.checkPlanGate(nextRow)
    if (gate) {
      // If anything blocks, it must NOT be the predecessor check — skip fixed that.
      expect(gate.reason).not.toMatch(/predecessor_not_completed/)
      expect(gate.reason).not.toMatch(/predecessor_deliverable_not_approved/)
    }
    // null = gate open = dispatch allowed; that's the success case.

    // Audit
    expect(countAudit('TASK_SKIPPED_AFTER_FAILURE', 'pS1')).toBe(1)
  })

  it('skip with no rationale records a generic reason', () => {
    seedProject('pS2')
    seedTask('tS2', 'pS2', { status: 'in_progress' })
    seedRow('wqFailed', 'pS2', 'tS2', 'plan-s2', 0, 'failed')

    chainFailureService.skipFailedTask('tS2', { actor: 'ceo' })
    const task = sqlite.getDb().prepare('SELECT status_reason FROM tasks WHERE id = ?').get('tS2')
    expect(task.status_reason).toBe('skipped_after_failure')
  })
})

// ─── cancel_plan status extension ────────────────────────────────────────

describe('cancel_plan — includes paused_upstream_failed', () => {
  it('flips paused_upstream_failed rows to cancelled alongside queued/scheduled/paused', () => {
    seedProject('pC1')
    seedRow('f', 'pC1', null, 'plan-c1', 0, 'failed')
    seedRow('d1', 'pC1', null, 'plan-c1', 1, 'paused_upstream_failed')
    seedRow('d2', 'pC1', null, 'plan-c1', 2, 'paused_upstream_failed')
    seedRow('d3', 'pC1', null, 'plan-c1', 3, 'queued')

    const result = planControl.cancelPlan('plan-c1', { actor: 'ceo' })
    // 3 rows flipped (two paused_upstream_failed + one queued); failed row untouched
    expect(result.rows).toBe(3)

    const statuses = sqlite.getDb().prepare(
      "SELECT status FROM work_queue WHERE plan_id = 'plan-c1' ORDER BY plan_sequence",
    ).all().map((r: any) => r.status)
    expect(statuses).toEqual(['failed', 'cancelled', 'cancelled', 'cancelled'])
  })
})
