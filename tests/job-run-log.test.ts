/**
 * Tests for jobRunLogService — create, complete, query run history.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let jrl: typeof import('../server/services/jobRunLogService.js')
let wq: typeof import('../server/services/workQueueService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `jrl-test-${Date.now()}.db`)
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

function makeJob() {
  return wq.create({
    type: 'general',
    title: 'Log test job',
    description: 'For run log tests',
    schedule_type: 'immediate',
  })
}

// ─── create() ───────────────────────────────────────────────────────────────

describe('jobRunLogService.create()', () => {
  it('creates a log entry with correct fields', () => {
    const job = makeJob()
    const log = jrl.create({ job_id: job.id, status: 'running', model_used: 'claude-sonnet' })
    expect(log).toBeTruthy()
    expect(log.id).toBeTruthy()
    expect(log.job_id).toBe(job.id)
    expect(log.status).toBe('running')
    expect(log.started_at).toBeTruthy()
    expect(log.model_used).toBe('claude-sonnet')
  })

  it('defaults started_at to now if not provided', () => {
    const job = makeJob()
    const before = new Date().toISOString()
    const log = jrl.create({ job_id: job.id, status: 'running' })
    expect(log.started_at >= before).toBe(true)
  })
})

// ─── complete() ─────────────────────────────────────────────────────────────

describe('jobRunLogService.complete()', () => {
  it('sets completed_at, duration_sec, actual_cost_usd, status', () => {
    const job = makeJob()
    const log = jrl.create({ job_id: job.id, status: 'running' })
    const completed = jrl.complete(log.id, {
      status: 'completed',
      actual_cost_usd: 0.25,
      result_summary: 'All good',
    })
    expect(completed.status).toBe('completed')
    expect(completed.completed_at).toBeTruthy()
    expect(completed.actual_cost_usd).toBe(0.25)
    expect(completed.result_summary).toBe('All good')
    expect(typeof completed.duration_sec).toBe('number')
  })
})

// ─── getByJobId() ───────────────────────────────────────────────────────────

describe('jobRunLogService.getByJobId()', () => {
  it('returns logs for a job, most recent first', () => {
    const job = makeJob()
    const log1 = jrl.create({ job_id: job.id, status: 'running', started_at: '2026-01-01T10:00:00Z' })
    jrl.complete(log1.id, { status: 'completed' })
    const log2 = jrl.create({ job_id: job.id, status: 'running', started_at: '2026-01-02T10:00:00Z' })
    jrl.complete(log2.id, { status: 'completed' })

    const logs = jrl.getByJobId(job.id)
    expect(logs).toHaveLength(2)
    // Most recent first (started_at DESC)
    expect(logs[0].started_at).toBe('2026-01-02T10:00:00Z')
    expect(logs[1].started_at).toBe('2026-01-01T10:00:00Z')
  })
})

// ─── getRecent() ────────────────────────────────────────────────────────────

describe('jobRunLogService.getRecent()', () => {
  it('returns last N logs', () => {
    const job = makeJob()
    for (let i = 0; i < 5; i++) {
      jrl.create({ job_id: job.id, status: 'running', started_at: `2026-01-0${i + 1}T10:00:00Z` })
    }
    const recent = jrl.getRecent(job.id, 3)
    expect(recent).toHaveLength(3)
    // Most recent first
    expect(recent[0].started_at).toBe('2026-01-05T10:00:00Z')
  })
})
