/**
 * Tests for schedulerService — public API surface and state management.
 * Does NOT test tick/dispatch (those require mocking external services).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let scheduler: typeof import('../server/services/schedulerService.js')
let wq: typeof import('../server/services/workQueueService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `sched-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  db.pragma('foreign_keys = OFF')

  // Import workQueueService first (scheduler depends on it)
  wq = await import('../server/services/workQueueService.js')

  // Mock the external dependencies that scheduler imports
  // We'll dynamically import scheduler but it will use the initialized DB
  scheduler = await import('../server/services/schedulerService.js')
})

afterAll(async () => {
  // Make sure scheduler is stopped before closing DB
  try { scheduler.stopScheduler() } catch { /* ok */ }
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  // Stop scheduler between tests to reset state
  try { scheduler.stopScheduler() } catch { /* ok */ }
  db.exec('DELETE FROM job_run_log')
  db.exec('DELETE FROM work_queue')
})

// ─── getStatus() ────────────────────────────────────────────────────────────

describe('schedulerService.getStatus()', () => {
  it('returns correct running state and job counts', () => {
    const status = scheduler.getStatus()
    expect(typeof status.running).toBe('boolean')
    expect(typeof status.monthlySpend).toBe('number')
    expect(typeof status.monthlyBudget).toBe('number')
    expect(status.jobCounts).toBeDefined()
    expect(typeof status.jobCounts.queued).toBe('number')
    expect(typeof status.jobCounts.scheduled).toBe('number')
    expect(typeof status.jobCounts.running).toBe('number')
    expect(typeof status.jobCounts.failed).toBe('number')
    expect(typeof status.jobCounts.paused).toBe('number')
  })

  it('reflects job counts accurately', () => {
    wq.create({
      type: 'general', title: 'Queued', description: 'test',
      schedule_type: 'immediate',
    })
    wq.create({
      type: 'general', title: 'Scheduled', description: 'test',
      schedule_type: 'once', scheduled_at: '2099-01-01T00:00:00Z',
    })

    const status = scheduler.getStatus()
    expect(status.jobCounts.queued).toBe(1)
    expect(status.jobCounts.scheduled).toBe(1)
  })
})

// ─── setMonthlyBudget() ────────────────────────────────────────────────────

describe('schedulerService.setMonthlyBudget()', () => {
  it('updates budget value', () => {
    scheduler.setMonthlyBudget(25)
    const status = scheduler.getStatus()
    expect(status.monthlyBudget).toBe(25)
  })

  it('getStatus reflects new budget', () => {
    scheduler.setMonthlyBudget(50)
    expect(scheduler.getStatus().monthlyBudget).toBe(50)
    scheduler.setMonthlyBudget(0)
    expect(scheduler.getStatus().monthlyBudget).toBe(0)
  })

  it('handles invalid input gracefully', () => {
    scheduler.setMonthlyBudget(-10)
    expect(scheduler.getStatus().monthlyBudget).toBe(0)
    scheduler.setMonthlyBudget(NaN)
    expect(scheduler.getStatus().monthlyBudget).toBe(0)
  })
})

// ─── startScheduler() / stopScheduler() ────────────────────────────────────

describe('schedulerService.startScheduler() / stopScheduler()', () => {
  it('start sets running=true', () => {
    // Use a very long interval to avoid actual ticks during test
    scheduler.startScheduler(999_999)
    expect(scheduler.getStatus().running).toBe(true)
    scheduler.stopScheduler()
  })

  it('stop sets running=false', () => {
    scheduler.startScheduler(999_999)
    scheduler.stopScheduler()
    expect(scheduler.getStatus().running).toBe(false)
  })

  it('double-start is safe (no error)', () => {
    scheduler.startScheduler(999_999)
    expect(() => scheduler.startScheduler(999_999)).not.toThrow()
    expect(scheduler.getStatus().running).toBe(true)
    scheduler.stopScheduler()
  })

  it('double-stop is safe (no error)', () => {
    scheduler.startScheduler(999_999)
    scheduler.stopScheduler()
    expect(() => scheduler.stopScheduler()).not.toThrow()
    expect(scheduler.getStatus().running).toBe(false)
  })
})
