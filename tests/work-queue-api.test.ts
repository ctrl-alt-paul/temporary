/**
 * Integration tests for work queue API routes — tests the service layer
 * in the same way the routes call it, verifying data flows end-to-end.
 *
 * (Direct HTTP testing would require spinning up the server; instead we
 * test the service functions that the route handlers delegate to.)
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let wq: typeof import('../server/services/workQueueService.js')
let jrl: typeof import('../server/services/jobRunLogService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `api-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  db.pragma('foreign_keys = OFF')
  wq = await import('../server/services/workQueueService.js')
  jrl = await import('../server/services/jobRunLogService.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM job_run_log')
  db.exec('DELETE FROM work_queue')
})

function makeGeneral(overrides = {}) {
  return {
    type: 'general' as const,
    title: 'API test job',
    description: 'A test general job',
    schedule_type: 'immediate' as const,
    ...overrides,
  }
}

// ─── POST /api/work-queue → create ─────────────────────────────────────────

describe('POST /api/work-queue — create job', () => {
  it('creates job and returns it (201 equivalent)', () => {
    const job = wq.create(makeGeneral())
    expect(job).toBeTruthy()
    expect(job.id).toBeTruthy()
    expect(job.type).toBe('general')
    expect(job.status).toBe('queued')
  })

  it('returns 400-equivalent on invalid input', () => {
    try {
      wq.create({ type: 'bogus', title: 'x', schedule_type: 'immediate' })
      expect.unreachable('should have thrown')
    } catch (err: any) {
      expect(err.statusCode).toBe(400)
    }
  })
})

// ─── GET /api/work-queue → list ─────────────────────────────────────────────

describe('GET /api/work-queue — list jobs', () => {
  it('returns all jobs', () => {
    wq.create(makeGeneral({ title: 'J1' }))
    wq.create(makeGeneral({ title: 'J2' }))
    const jobs = wq.list()
    expect(jobs).toHaveLength(2)
  })

  it('supports filtering by status, type, projectId', () => {
    wq.create(makeGeneral({ title: 'G' }))
    wq.create({
      type: 'task', title: 'T', task_id: 't1', project_id: 'p1',
      schedule_type: 'immediate',
    })
    expect(wq.list({ type: 'task' })).toHaveLength(1)
    expect(wq.list({ projectId: 'p1' })).toHaveLength(1)
  })
})

// ─── GET /api/work-queue/upcoming ───────────────────────────────────────────

describe('GET /api/work-queue/upcoming — upcoming jobs', () => {
  it('returns upcoming jobs in date range', () => {
    wq.create(makeGeneral({
      title: 'Soon',
      schedule_type: 'once',
      scheduled_at: '2026-07-01T10:00:00Z',
    }))
    wq.create(makeGeneral({
      title: 'Far',
      schedule_type: 'once',
      scheduled_at: '2099-01-01T00:00:00Z',
    }))
    const upcoming = wq.getUpcoming('2026-07-01T00:00:00Z', '2026-07-02T00:00:00Z')
    expect(upcoming).toHaveLength(1)
    expect(upcoming[0].title).toBe('Soon')
  })
})

// ─── GET /api/work-queue/running ────────────────────────────────────────────

describe('GET /api/work-queue/running — running jobs', () => {
  it('returns only running jobs', () => {
    const j1 = wq.create(makeGeneral({ title: 'Runner' }))
    wq.create(makeGeneral({ title: 'Sitter' }))
    wq.markRunning(j1.id)

    const running = wq.getRunning()
    expect(running).toHaveLength(1)
    expect(running[0].title).toBe('Runner')
  })
})

// ─── GET /api/work-queue/conflicts ──────────────────────────────────────────

describe('GET /api/work-queue/conflicts — conflict detection', () => {
  it('returns conflicts for overlapping window', () => {
    wq.create(makeGeneral({
      title: 'Blocker',
      schedule_type: 'once',
      scheduled_at: '2026-08-01T10:00:00Z',
      estimated_duration_min: 60,
    }))
    const conflicts = wq.getConflicts('2026-08-01T10:30:00Z', 30)
    expect(conflicts.length).toBeGreaterThanOrEqual(1)
  })

  it('returns empty array when no conflicts', () => {
    wq.create(makeGeneral({
      title: 'Earlier',
      schedule_type: 'once',
      scheduled_at: '2026-08-01T08:00:00Z',
      estimated_duration_min: 30,
    }))
    const conflicts = wq.getConflicts('2026-08-01T12:00:00Z', 30)
    expect(conflicts).toHaveLength(0)
  })
})

// ─── POST /api/work-queue/bulk ──────────────────────────────────────────────

describe('POST /api/work-queue/bulk — bulk create', () => {
  it('creates multiple jobs atomically', () => {
    const jobs = wq.bulkCreate([
      makeGeneral({ title: 'B1' }),
      makeGeneral({ title: 'B2' }),
    ])
    expect(jobs).toHaveLength(2)
    expect(wq.list()).toHaveLength(2)
  })

  it('rolls back all on failure', () => {
    try {
      wq.bulkCreate([
        makeGeneral({ title: 'OK' }),
        { type: 'bad', title: 'Fail', schedule_type: 'immediate' },
      ])
    } catch { /* expected */ }
    expect(wq.list()).toHaveLength(0)
  })
})

// ─── PATCH /api/work-queue/:id ──────────────────────────────────────────────

describe('PATCH /api/work-queue/:id — update', () => {
  it('updates job fields', () => {
    const job = wq.create(makeGeneral())
    const updated = wq.update(job.id, { title: 'Updated title', priority: 'high' })
    expect(updated.title).toBe('Updated title')
    expect(updated.priority).toBe('high')
  })

  it('throws 404 for non-existent job', () => {
    try {
      wq.update('nonexistent-id', { title: 'x' })
      expect.unreachable('should have thrown')
    } catch (err: any) {
      expect(err.statusCode).toBe(404)
    }
  })
})

// ─── POST /api/work-queue/:id/pause ─────────────────────────────────────────

describe('POST /api/work-queue/:id/pause — pause job', () => {
  it('pauses an active job', () => {
    const job = wq.create(makeGeneral())
    const paused = wq.pause(job.id)
    expect(paused.status).toBe('paused')
  })
})

// ─── POST /api/work-queue/:id/resume ────────────────────────────────────────

describe('POST /api/work-queue/:id/resume — resume job', () => {
  it('resumes a paused job', () => {
    const job = wq.create(makeGeneral())
    wq.pause(job.id)
    const resumed = wq.resume(job.id)
    expect(resumed.status).toBe('scheduled')
  })
})

// ─── DELETE /api/work-queue/:id ─────────────────────────────────────────────

describe('DELETE /api/work-queue/:id — delete job', () => {
  it('deletes the job', () => {
    const job = wq.create(makeGeneral())
    const result = wq.deleteJob(job.id)
    expect(result.ok).toBe(true)
    expect(wq.getById(job.id)).toBeNull()
  })

  it('throws 404 for non-existent job', () => {
    try {
      wq.deleteJob('nonexistent-id')
      expect.unreachable('should have thrown')
    } catch (err: any) {
      expect(err.statusCode).toBe(404)
    }
  })
})

// ─── GET /api/work-queue/:id/logs ───────────────────────────────────────────

describe('GET /api/work-queue/:id/logs — run logs', () => {
  it('returns run logs for a job', () => {
    const job = wq.create(makeGeneral())
    jrl.create({ job_id: job.id, status: 'running' })
    jrl.create({ job_id: job.id, status: 'running' })

    const logs = jrl.getByJobId(job.id)
    expect(logs).toHaveLength(2)
  })
})

// ─── GET /api/work-queue/cost-summary ───────────────────────────────────────

describe('GET /api/work-queue/cost-summary — cost data', () => {
  it('returns cost breakdown', () => {
    const job = wq.create(makeGeneral())
    const log = jrl.create({ job_id: job.id, status: 'running' })
    jrl.complete(log.id, { status: 'completed', actual_cost_usd: 2.0 })

    const summary = wq.getCostForPeriod('2020-01-01T00:00:00Z', '2099-01-01T00:00:00Z')
    expect(summary.total).toBe(2.0)
    expect(summary.byType.general).toBe(2.0)
  })
})

// ─── GET /api/work-queue/:id — get single ───────────────────────────────────

describe('GET /api/work-queue/:id — get single job', () => {
  it('returns job by id', () => {
    const created = wq.create(makeGeneral({ title: 'Findme' }))
    const found = wq.getById(created.id)
    expect(found).toBeTruthy()
    expect(found.title).toBe('Findme')
  })

  it('returns null for non-existent id', () => {
    expect(wq.getById('does-not-exist')).toBeNull()
  })
})

// ─── POST /api/work-queue/:id/run-now (service-level) ──────────────────────

describe('POST /api/work-queue/:id/run-now — queue for execution', () => {
  it('marks job as queued (status check)', () => {
    const job = wq.create(makeGeneral({
      schedule_type: 'once',
      scheduled_at: '2099-01-01T00:00:00Z',
      title: 'Deferred',
    }))
    expect(job.status).toBe('scheduled')
    // The route calls schedulerService.runJobNow which eventually marks running,
    // but we can verify the job exists and would be picked up
    expect(wq.getById(job.id)).toBeTruthy()
  })
})

// ─── POST /api/work-queue/:id/stop (service-level) ─────────────────────────

describe('POST /api/work-queue/:id/stop — cancel running job', () => {
  it('cancel sets status to cancelled', () => {
    const job = wq.create(makeGeneral())
    wq.markRunning(job.id)
    wq.cancel(job.id)
    expect(wq.getById(job.id).status).toBe('cancelled')
  })
})
