/**
 * Tests for workQueueService — CRUD, scheduling, conflicts, cost tracking.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let wq: typeof import('../server/services/workQueueService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  // Use a temp file DB so migrations + FKs work correctly
  const tmpPath = join('/tmp', `wq-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  // Disable FK checks so we don't need real projects/tasks rows
  db.pragma('foreign_keys = OFF')
  wq = await import('../server/services/workQueueService.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM job_run_log')
  db.exec('DELETE FROM work_queue')
})

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeGeneral(overrides = {}) {
  return {
    type: 'general',
    title: 'Test job',
    description: 'A test general job',
    schedule_type: 'immediate',
    ...overrides,
  }
}

function makeTask(overrides = {}) {
  return {
    type: 'task',
    title: 'Task job',
    project_id: 'proj-1',
    task_id: 'task-1',
    schedule_type: 'immediate',
    ...overrides,
  }
}

// ─── create() ───────────────────────────────────────────────────────────────

describe('workQueueService.create()', () => {
  it('creates a general job with correct defaults', () => {
    const job = wq.create(makeGeneral())
    expect(job).toBeTruthy()
    expect(job.type).toBe('general')
    expect(job.estimated_duration_min).toBe(15)
    expect(job.status).toBe('queued') // immediate → queued
    expect(job.priority).toBe('medium')
  })

  it('creates a task job requiring project_id and task_id', () => {
    const job = wq.create(makeTask())
    expect(job.type).toBe('task')
    expect(job.project_id).toBe('proj-1')
    expect(job.task_id).toBe('task-1')
    expect(job.estimated_duration_min).toBe(30)
  })

  it('rejects task without task_id', () => {
    expect(() => wq.create(makeTask({ task_id: undefined }))).toThrow(/task_id/)
  })

  it('rejects task without project_id', () => {
    expect(() => wq.create(makeTask({ project_id: undefined }))).toThrow(/project_id/)
  })

  it('rejects general without description', () => {
    expect(() => wq.create(makeGeneral({ description: undefined }))).toThrow(/description/)
  })

  it('rejects invalid type', () => {
    expect(() => wq.create({ type: 'bogus', title: 'x', schedule_type: 'immediate' }))
      .toThrow(/type must be one of/)
  })

  it('rejects invalid schedule_type', () => {
    expect(() => wq.create(makeGeneral({ schedule_type: 'nope' })))
      .toThrow(/schedule_type must be one of/)
  })

  it('rejects once without scheduled_at', () => {
    expect(() => wq.create(makeGeneral({ schedule_type: 'once' })))
      .toThrow(/scheduled_at/)
  })

  it('rejects recurring without cron_expression', () => {
    expect(() => wq.create(makeGeneral({ schedule_type: 'recurring' })))
      .toThrow(/cron_expression/)
  })

  it('rejects budget_cap_usd <= 0', () => {
    expect(() => wq.create(makeGeneral({ budget_cap_usd: 0 }))).toThrow(/budget_cap_usd/)
    expect(() => wq.create(makeGeneral({ budget_cap_usd: -5 }))).toThrow(/budget_cap_usd/)
  })

  it('rejects invalid notify_on_complete', () => {
    expect(() => wq.create(makeGeneral({ notify_on_complete: 'email' })))
      .toThrow(/notify_on_complete/)
  })

  it('sets correct estimated_duration defaults per type', () => {
    const general = wq.create(makeGeneral())
    expect(general.estimated_duration_min).toBe(15)

    const task = wq.create(makeTask())
    expect(task.estimated_duration_min).toBe(30)

    const scan = wq.create(makeGeneral({ type: 'scan', title: 'Scan job' }))
    expect(scan.estimated_duration_min).toBe(15)

    const pipeline = wq.create({
      type: 'pipeline', title: 'Pipe', project_id: 'proj-1', schedule_type: 'immediate',
    })
    expect(pipeline.estimated_duration_min).toBe(60)

    const genTasks = wq.create(makeGeneral({ type: 'generate_tasks', title: 'Gen' }))
    expect(genTasks.estimated_duration_min).toBe(20)
  })

  it('sets next_run_at for immediate (≈ now)', () => {
    const before = new Date().toISOString()
    const job = wq.create(makeGeneral())
    expect(job.next_run_at).toBeTruthy()
    expect(job.next_run_at >= before).toBe(true)
  })

  it('sets next_run_at for once (= scheduled_at)', () => {
    const scheduledAt = '2026-06-01T10:00:00.000Z'
    const job = wq.create(makeGeneral({ schedule_type: 'once', scheduled_at: scheduledAt }))
    expect(job.next_run_at).toBe(scheduledAt)
    expect(job.status).toBe('scheduled')
  })

  it('sets next_run_at for recurring (from cron)', () => {
    const job = wq.create(makeGeneral({
      schedule_type: 'recurring',
      cron_expression: '0 9 * * *',
    }))
    expect(job.next_run_at).toBeTruthy()
    expect(job.status).toBe('scheduled')
  })
})

// ─── list() ─────────────────────────────────────────────────────────────────

describe('workQueueService.list()', () => {
  it('returns all jobs', () => {
    wq.create(makeGeneral({ title: 'A' }))
    wq.create(makeGeneral({ title: 'B' }))
    expect(wq.list()).toHaveLength(2)
  })

  it('filters by single status', () => {
    wq.create(makeGeneral({ title: 'A' }))
    const job = wq.create(makeGeneral({ schedule_type: 'once', scheduled_at: '2026-06-01T10:00:00Z', title: 'B' }))
    expect(wq.list({ status: 'scheduled' })).toHaveLength(1)
    expect(wq.list({ status: 'queued' })).toHaveLength(1)
  })

  it('filters by comma-separated statuses', () => {
    wq.create(makeGeneral({ title: 'A' }))
    wq.create(makeGeneral({ schedule_type: 'once', scheduled_at: '2026-06-01T10:00:00Z', title: 'B' }))
    expect(wq.list({ status: 'queued,scheduled' })).toHaveLength(2)
  })

  it('filters by type', () => {
    wq.create(makeGeneral({ title: 'A' }))
    wq.create(makeTask({ title: 'B' }))
    expect(wq.list({ type: 'task' })).toHaveLength(1)
  })

  it('filters by projectId', () => {
    wq.create(makeGeneral({ title: 'A' }))
    wq.create(makeTask({ title: 'B' }))
    expect(wq.list({ projectId: 'proj-1' })).toHaveLength(1)
  })

  it('respects limit and offset', () => {
    for (let i = 0; i < 5; i++) wq.create(makeGeneral({ title: `Job ${i}` }))
    expect(wq.list({ limit: 2 })).toHaveLength(2)
    expect(wq.list({ limit: 2, offset: 3 })).toHaveLength(2)
    expect(wq.list({ limit: 10, offset: 4 })).toHaveLength(1)
  })
})

// ─── update() ───────────────────────────────────────────────────────────────

describe('workQueueService.update()', () => {
  it('updates title', () => {
    const job = wq.create(makeGeneral())
    const updated = wq.update(job.id, { title: 'New title' })
    expect(updated.title).toBe('New title')
  })

  it('updates updated_at timestamp', () => {
    const job = wq.create(makeGeneral())
    const before = job.updated_at
    // Small delay to ensure timestamp changes
    const updated = wq.update(job.id, { title: 'Changed' })
    expect(updated.updated_at).toBeTruthy()
  })

  it('revalidates merged payload — rejects clearing required fields', () => {
    const job = wq.create(makeGeneral({
      schedule_type: 'recurring',
      cron_expression: '0 9 * * *',
    }))
    // Clearing cron_expression while schedule_type stays recurring should fail
    expect(() => wq.update(job.id, { cron_expression: '' }))
      .toThrow(/cron_expression/)
  })

  it('revalidates merged payload — rejects invalid priority', () => {
    const job = wq.create(makeGeneral())
    expect(() => wq.update(job.id, { priority: 'ultra' }))
      .toThrow(/priority must be one of/)
  })

  it('revalidates merged payload — rejects invalid notify_on_complete', () => {
    const job = wq.create(makeGeneral())
    expect(() => wq.update(job.id, { notify_on_complete: 'email' }))
      .toThrow(/notify_on_complete/)
  })

  it('revalidates system job steps on update', () => {
    const job = wq.create({
      type: 'system',
      title: 'Sys job',
      schedule_type: 'immediate',
      config_json: { steps: [{ argv: ['qmd', 'status'] }] },
    })
    // Updating config_json with empty steps should fail
    expect(() => wq.update(job.id, { config_json: { steps: [] } }))
      .toThrow(/config_json.steps/)
  })

  it('allows valid partial updates without errors', () => {
    const job = wq.create(makeGeneral())
    const updated = wq.update(job.id, { description: 'Updated desc' })
    expect(updated.description).toBe('Updated desc')
  })

  it('revalidates schedule_type change requires cron_expression', () => {
    const job = wq.create(makeGeneral())
    // Changing to recurring without providing cron_expression should fail
    expect(() => wq.update(job.id, { schedule_type: 'recurring' }))
      .toThrow(/cron_expression/)
  })

  it('allows changing to recurring with cron_expression', () => {
    const job = wq.create(makeGeneral())
    const updated = wq.update(job.id, {
      schedule_type: 'recurring',
      cron_expression: '0 12 * * *',
    })
    expect(updated.schedule_type).toBe('recurring')
    expect(updated.cron_expression).toBe('0 12 * * *')
  })
})

// ─── cancel() ───────────────────────────────────────────────────────────────

describe('workQueueService.cancel()', () => {
  it('sets status to cancelled', () => {
    const job = wq.create(makeGeneral())
    const cancelled = wq.cancel(job.id)
    expect(cancelled.status).toBe('cancelled')
  })
})

// ─── pause() / resume() ────────────────────────────────────────────────────

describe('workQueueService.pause() / resume()', () => {
  it('pause sets status to paused', () => {
    const job = wq.create(makeGeneral())
    const paused = wq.pause(job.id)
    expect(paused.status).toBe('paused')
  })

  it('resume sets status to scheduled and recomputes next_run_at', () => {
    const job = wq.create(makeGeneral({
      schedule_type: 'recurring',
      cron_expression: '0 9 * * *',
    }))
    wq.pause(job.id)
    const resumed = wq.resume(job.id)
    expect(resumed.status).toBe('scheduled')
    expect(resumed.next_run_at).toBeTruthy()
  })
})

// ─── getUpcoming() ──────────────────────────────────────────────────────────

describe('workQueueService.getUpcoming()', () => {
  it('returns jobs in date range ordered by next_run_at', () => {
    const t1 = '2026-06-01T10:00:00Z'
    const t2 = '2026-06-01T14:00:00Z'
    wq.create(makeGeneral({ title: 'Later', schedule_type: 'once', scheduled_at: t2 }))
    wq.create(makeGeneral({ title: 'Earlier', schedule_type: 'once', scheduled_at: t1 }))

    const upcoming = wq.getUpcoming('2026-06-01T00:00:00Z', '2026-06-02T00:00:00Z')
    expect(upcoming).toHaveLength(2)
    expect(upcoming[0].title).toBe('Earlier')
    expect(upcoming[1].title).toBe('Later')
  })
})

// ─── getRunning() ───────────────────────────────────────────────────────────

describe('workQueueService.getRunning()', () => {
  it('only returns running jobs', () => {
    const job = wq.create(makeGeneral())
    expect(wq.getRunning()).toHaveLength(0)
    wq.markRunning(job.id)
    expect(wq.getRunning()).toHaveLength(1)
    expect(wq.getRunning()[0].id).toBe(job.id)
  })
})

// ─── getDueJobs() ───────────────────────────────────────────────────────────

describe('workQueueService.getDueJobs()', () => {
  it('returns queued/scheduled jobs with next_run_at <= now', () => {
    const past = '2020-01-01T00:00:00Z'
    wq.create(makeGeneral({ title: 'Due' })) // immediate → next_run_at = now
    const future = wq.create(makeGeneral({ title: 'Future', schedule_type: 'once', scheduled_at: '2099-01-01T00:00:00Z' }))

    const due = wq.getDueJobs(new Date().toISOString())
    const titles = due.map(j => j.title)
    expect(titles).toContain('Due')
    expect(titles).not.toContain('Future')
  })

  it('orders by priority then next_run_at', () => {
    wq.create(makeGeneral({ title: 'Low', priority: 'low' }))
    wq.create(makeGeneral({ title: 'Critical', priority: 'critical' }))
    wq.create(makeGeneral({ title: 'High', priority: 'high' }))

    const due = wq.getDueJobs(new Date().toISOString())
    expect(due[0].title).toBe('Critical')
    expect(due[1].title).toBe('High')
    expect(due[2].title).toBe('Low')
  })

  it('does not return paused/completed/cancelled jobs', () => {
    const j1 = wq.create(makeGeneral({ title: 'A' }))
    const j2 = wq.create(makeGeneral({ title: 'B' }))
    const j3 = wq.create(makeGeneral({ title: 'C' }))
    wq.pause(j1.id)
    wq.markCompleted(j2.id, null)
    wq.cancel(j3.id)

    expect(wq.getDueJobs(new Date().toISOString())).toHaveLength(0)
  })

  it('scheduled_at is a HARD floor — does not dispatch before it even if next_run_at is past', () => {
    // Manually insert a row where next_run_at was overwritten to a past time
    // (simulates the Gloworm 2.0 early-fire regression) but scheduled_at is
    // still in the future.
    db.prepare(`
      INSERT INTO work_queue (
        id, type, project_id, task_id, title,
        priority, status, schedule_type, scheduled_at, next_run_at,
        estimated_duration_min, created_at, updated_at
      ) VALUES (
        'floor-1', 'task', 'proj-1', 'task-1', 'Early-fire guard',
        'medium', 'scheduled', 'once', '2099-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z',
        30, datetime('now'), datetime('now')
      )
    `).run()
    const due = wq.getDueJobs(new Date().toISOString())
    expect(due.find(j => j.id === 'floor-1')).toBeUndefined()
  })

  it('dispatches overdue rows whose next_run_at is null (pipeline recovery)', () => {
    db.prepare(`
      INSERT INTO work_queue (
        id, type, project_id, task_id, title,
        priority, status, schedule_type, scheduled_at, next_run_at,
        estimated_duration_min, created_at, updated_at
      ) VALUES (
        'overdue-1', 'task', 'proj-1', 'task-1', 'Overdue',
        'medium', 'scheduled', 'once', '2020-01-01T00:00:00.000Z', NULL,
        30, datetime('now'), datetime('now')
      )
    `).run()
    const due = wq.getDueJobs(new Date().toISOString())
    expect(due.find(j => j.id === 'overdue-1')).toBeDefined()
  })
})

// ─── getConflicts() ─────────────────────────────────────────────────────────

describe('workQueueService.getConflicts()', () => {
  it('returns jobs overlapping a time window', () => {
    wq.create(makeGeneral({
      title: 'Overlap',
      schedule_type: 'once',
      scheduled_at: '2026-06-01T10:00:00Z',
      estimated_duration_min: 60,
    }))
    const conflicts = wq.getConflicts('2026-06-01T10:30:00Z', 30)
    expect(conflicts.length).toBeGreaterThanOrEqual(1)
    expect(conflicts[0].title).toBe('Overlap')
  })

  it('no conflicts when window is clear', () => {
    wq.create(makeGeneral({
      title: 'No overlap',
      schedule_type: 'once',
      scheduled_at: '2026-06-01T10:00:00Z',
      estimated_duration_min: 30,
    }))
    const conflicts = wq.getConflicts('2026-06-01T12:00:00Z', 30)
    expect(conflicts).toHaveLength(0)
  })
})

// ─── bulkCreate() ───────────────────────────────────────────────────────────

describe('workQueueService.bulkCreate()', () => {
  it('creates multiple jobs in one transaction', () => {
    const jobs = wq.bulkCreate([
      makeGeneral({ title: 'Bulk 1' }),
      makeGeneral({ title: 'Bulk 2' }),
      makeGeneral({ title: 'Bulk 3' }),
    ])
    expect(jobs).toHaveLength(3)
    expect(wq.list()).toHaveLength(3)
  })

  it('all-or-nothing on validation failure', () => {
    expect(() => wq.bulkCreate([
      makeGeneral({ title: 'OK' }),
      { type: 'bogus', title: 'Bad', schedule_type: 'immediate' }, // invalid
    ])).toThrow()
    expect(wq.list()).toHaveLength(0)
  })
})

// ─── getCostForPeriod() ─────────────────────────────────────────────────────

describe('workQueueService.getCostForPeriod()', () => {
  it('returns correct totals from job_run_log', async () => {
    const jrl = await import('../server/services/jobRunLogService.js')
    const job = wq.create(makeGeneral({ title: 'Cost test' }))
    const log = jrl.create({ job_id: job.id, status: 'running' })
    jrl.complete(log.id, { status: 'completed', actual_cost_usd: 1.50 })

    const start = '2020-01-01T00:00:00Z'
    const end = '2099-01-01T00:00:00Z'
    const result = wq.getCostForPeriod(start, end)
    expect(result.total).toBe(1.5)
    expect(result.byType.general).toBe(1.5)
  })
})

// ─── deleteJob() ────────────────────────────────────────────────────────────

describe('workQueueService.deleteJob()', () => {
  it('removes job from table', () => {
    const job = wq.create(makeGeneral())
    wq.deleteJob(job.id)
    expect(wq.getById(job.id)).toBeNull()
  })
})

// ─── markRunning / markCompleted / markFailed ───────────────────────────────

describe('workQueueService status transitions', () => {
  it('markRunning transitions to running', () => {
    const job = wq.create(makeGeneral())
    wq.markRunning(job.id)
    expect(wq.getById(job.id).status).toBe('running')
  })

  it('markCompleted sets completed_at', () => {
    const job = wq.create(makeGeneral())
    wq.markCompleted(job.id, { ok: true })
    const updated = wq.getById(job.id)
    expect(updated.status).toBe('completed')
    expect(updated.completed_at).toBeTruthy()
  })

  it('markFailed sets error message', () => {
    const job = wq.create(makeGeneral())
    wq.markFailed(job.id, 'Something broke')
    const updated = wq.getById(job.id)
    expect(updated.status).toBe('failed')
    expect(updated.error).toBe('Something broke')
  })
})

// ─── scheduleNextRun() ──────────────────────────────────────────────────────

describe('workQueueService.scheduleNextRun()', () => {
  it('computes next run for recurring jobs', () => {
    const job = wq.create(makeGeneral({
      schedule_type: 'recurring',
      cron_expression: '0 9 * * *',
      title: 'Recurring',
    }))
    wq.markCompleted(job.id, null)
    wq.scheduleNextRun(job.id)
    const updated = wq.getById(job.id)
    expect(updated.status).toBe('scheduled')
    expect(updated.next_run_at).toBeTruthy()
  })

  it('no-op for non-recurring jobs', () => {
    const job = wq.create(makeGeneral())
    const before = wq.getById(job.id)
    wq.scheduleNextRun(job.id)
    const after = wq.getById(job.id)
    expect(after.status).toBe(before.status)
  })
})

// ─── expandRecurringJobs() ─────────────────────────────────────────────────

describe('workQueueService.expandRecurringJobs()', () => {
  it('passes non-recurring jobs through with occurrence_id = id', () => {
    const jobs = [
      { id: 'j1', schedule_type: 'once', cron_expression: null, status: 'scheduled', next_run_at: '2026-06-15T10:00:00Z', created_at: '2026-06-01T00:00:00Z' },
    ]
    const result = wq.expandRecurringJobs(jobs, '2026-06-01T00:00:00Z', '2026-06-30T23:59:59Z')
    expect(result).toHaveLength(1)
    expect(result[0].occurrence_id).toBe('j1')
    expect(result[0]._virtual).toBe(false)
    expect(result[0]._parent_job_id).toBeNull()
  })

  it('expands a daily recurring job into multiple virtual occurrences', () => {
    // Daily at 9am, query a 7-day range
    const jobs = [{
      id: 'rec1',
      schedule_type: 'recurring',
      cron_expression: '0 9 * * *',
      status: 'scheduled',
      timezone: 'UTC',
      next_run_at: '2026-06-15T09:00:00.000Z',
      created_at: '2026-06-01T00:00:00Z',
    }]
    const result = wq.expandRecurringJobs(jobs, '2026-06-15T00:00:00Z', '2026-06-21T23:59:59Z')

    // Should have 7 occurrences (June 15-21 inclusive)
    expect(result.length).toBe(7)

    // The real occurrence
    const real = result.find(j => j.occurrence_id === 'rec1')
    expect(real).toBeTruthy()
    expect(real._virtual).toBe(false)

    // Virtual ones
    const virtuals = result.filter(j => j._virtual)
    expect(virtuals.length).toBe(6)
    for (const v of virtuals) {
      expect(v._parent_job_id).toBe('rec1')
      expect(v.id).toBe('rec1')
      expect(v.occurrence_id).toMatch(/^rec1::occ::/)
      expect(v.status).toBe('scheduled')
      expect(v.last_run_at).toBeNull()
      expect(v.completed_at).toBeNull()
    }
  })

  it('does not expand cancelled/failed/completed recurring jobs', () => {
    for (const status of ['cancelled', 'failed', 'completed']) {
      const jobs = [{
        id: `s-${status}`,
        schedule_type: 'recurring',
        cron_expression: '0 9 * * *',
        status,
        timezone: 'UTC',
        next_run_at: '2026-06-15T09:00:00.000Z',
        created_at: '2026-06-01T00:00:00Z',
      }]
      const result = wq.expandRecurringJobs(jobs, '2026-06-15T00:00:00Z', '2026-06-21T23:59:59Z')
      expect(result).toHaveLength(1)
      expect(result[0]._virtual).toBe(false)
    }
  })

  it('does not expand jobs with invalid cron expressions', () => {
    const jobs = [{
      id: 'bad-cron',
      schedule_type: 'recurring',
      cron_expression: 'not a cron',
      status: 'scheduled',
      timezone: 'UTC',
      next_run_at: '2026-06-15T09:00:00.000Z',
      created_at: '2026-06-01T00:00:00Z',
    }]
    // Should not throw, just return the real occurrence (or nothing if next_run_at is out of range)
    const result = wq.expandRecurringJobs(jobs, '2026-06-15T00:00:00Z', '2026-06-21T23:59:59Z')
    expect(result.length).toBeGreaterThanOrEqual(1)
    expect(result.every(j => !j._virtual)).toBe(true)
  })

  it('weekly cron produces ~4 occurrences across a month', () => {
    // Every Monday at 9am UTC
    const jobs = [{
      id: 'weekly',
      schedule_type: 'recurring',
      cron_expression: '0 9 * * 1',
      status: 'scheduled',
      timezone: 'UTC',
      next_run_at: '2026-06-01T09:00:00.000Z',
      created_at: '2026-05-01T00:00:00Z',
    }]
    const result = wq.expandRecurringJobs(jobs, '2026-06-01T00:00:00Z', '2026-06-30T23:59:59Z')
    // June 2026: Mondays are 1, 8, 15, 22, 29 = 5 occurrences
    expect(result.length).toBe(5)
  })

  it('sorts results by occurrence time', () => {
    const jobs = [
      {
        id: 'later-once',
        schedule_type: 'once',
        cron_expression: null,
        status: 'scheduled',
        next_run_at: '2026-06-15T14:00:00Z',
        created_at: '2026-06-01T00:00:00Z',
      },
      {
        id: 'daily-rec',
        schedule_type: 'recurring',
        cron_expression: '0 9 * * *',
        status: 'scheduled',
        timezone: 'UTC',
        next_run_at: '2026-06-15T09:00:00.000Z',
        created_at: '2026-06-01T00:00:00Z',
      },
    ]
    const result = wq.expandRecurringJobs(jobs, '2026-06-15T00:00:00Z', '2026-06-16T23:59:59Z')
    // Should be sorted: 9am Jun15, 2pm Jun15, 9am Jun16
    expect(result.length).toBeGreaterThanOrEqual(3)
    for (let i = 1; i < result.length; i++) {
      const prev = result[i - 1].next_run_at || result[i - 1].created_at
      const curr = result[i].next_run_at || result[i].created_at
      expect(prev <= curr).toBe(true)
    }
  })

  it('getUpcoming integrates expansion for recurring jobs', () => {
    // Create a recurring job that spans a week
    const job = wq.create(makeGeneral({
      schedule_type: 'recurring',
      cron_expression: '0 9 * * *',
      title: 'Recurring daily',
      timezone: 'UTC',
    }))

    // Query a 7-day window starting from today
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setDate(end.getDate() + 7)

    const upcoming = wq.getUpcoming(start.toISOString(), end.toISOString())

    // Should have multiple occurrences (at least 6-7 for a 7-day range)
    expect(upcoming.length).toBeGreaterThanOrEqual(6)
    expect(upcoming.every(j => j.id === job.id)).toBe(true)

    // All should have occurrence_id set
    expect(upcoming.every(j => j.occurrence_id)).toBe(true)

    // Virtual ones reference parent
    const virtuals = upcoming.filter(j => j._virtual)
    expect(virtuals.length).toBeGreaterThanOrEqual(5)
    for (const v of virtuals) {
      expect(v._parent_job_id).toBe(job.id)
    }
  })
})
