// Scheduler lifecycle + public API.
//
// Boot: startScheduler() spins a 60s setInterval that calls tick(). On first
// start it also migrates any legacy scan-profile rows into the work_queue.
// Shutdown: stopScheduler() clears the interval.
//
// Public operations: getStatus (dashboard), setMonthlyBudget (legacy shim —
// real enforcement lives in dex/gates/budgetGate), runJobNow (manual kickoff),
// stopJob (cancel + kill system child process).

import * as workQueueService from '../workQueueService.js'
import * as taskRunner from '../taskRunnerService.js'
import * as scanProfileRepo from '../../repos/scanProfileRepo.js'
import { getDb } from '../../db/sqlite.js'
import { tick } from './tick.js'
import { executeJob } from './dispatch.js'
import { killSystemProcess } from './systemJobs.js'

// ─── Module state ───────────────────────────────────────────────────────────

let intervalId = null
let running = false
// Legacy monthlyBudget state retained as a compatibility shim — the unified
// budget gate (dex/gates/budgetGate.js) is now the authoritative enforcement
// layer inside tick(). setMonthlyBudget() writes through to the seed gate
// row so old callers still work. Task #39.
let monthlyBudget = 10.0
const MAX_CONCURRENT = 2

// ─── Start / stop ───────────────────────────────────────────────────────────

export function startScheduler(intervalMs = 60_000) {
  if (running) return
  running = true
  migrateScanProfiles()
  intervalId = setInterval(() => tick(), intervalMs)
  console.log(`[Scheduler] Started — checking every ${intervalMs / 1000}s`)
}

export function stopScheduler() {
  if (!running) return
  if (intervalId) clearInterval(intervalId)
  intervalId = null
  running = false
  console.log('[Scheduler] Stopped')
}

/**
 * Compatibility shim: update the seed dollar/month gate row. Old callers
 * (routes/scheduler.js PUT /api/scheduler/budget) still work; the actual
 * enforcement happens in tick() via budgetGateService.check(). Task #39.
 */
export function setMonthlyBudget(budget) {
  monthlyBudget = Math.max(0, Number(budget) || 0)
  try {
    getDb().prepare(
      `UPDATE dex_budget_gates SET limit_value = ?, updated_at = datetime('now')
       WHERE scope = 'global' AND dimension = 'dollar' AND period = 'month'`,
    ).run(monthlyBudget)
  } catch (err) {
    console.warn('[Scheduler] setMonthlyBudget shim failed to update gate row:', err.message)
  }
}

// ─── Read-only status ──────────────────────────────────────────────────────

export function getStatus() {
  const queued = workQueueService.list({ status: 'queued' }).length
  const scheduled = workQueueService.list({ status: 'scheduled' }).length
  const runningJobs = workQueueService.getRunning().length
  const failed = workQueueService.list({ status: 'failed' }).length
  const paused = workQueueService.list({ status: 'paused' }).length

  // Monthly spend from job_run_log (current calendar month)
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString()
  const costData = workQueueService.getCostForPeriod(monthStart, monthEnd)

  return {
    running,
    monthlySpend: Math.round((costData?.total || 0) * 10000) / 10000,
    monthlyBudget,
    jobCounts: { queued, scheduled, running: runningJobs, failed, paused },
  }
}

// ─── Manual control ────────────────────────────────────────────────────────

export async function runJobNow(jobId) {
  const job = workQueueService.getById(jobId)
  if (!job) throw Object.assign(new Error('Job not found'), { statusCode: 404 })

  const runningCount = workQueueService.getRunning().length
  if (runningCount >= MAX_CONCURRENT) {
    workQueueService.update(jobId, {})
    return { queued: true, message: 'At max concurrency, job will run on next tick' }
  }

  await executeJob(job)
  return { ok: true }
}

export async function stopJob(jobId) {
  const job = workQueueService.getById(jobId)
  if (!job) throw Object.assign(new Error('Job not found'), { statusCode: 404 })

  try {
    if (job.type === 'task' && job.task_id) {
      await taskRunner.abortTask(job.task_id)
    } else if (job.type === 'pipeline' && job.project_id) {
      await taskRunner.cancelPipeline(job.project_id)
    } else if (job.type === 'system') {
      killSystemProcess(jobId)
    }
  } catch (err) {
    console.error(`[Scheduler] Error stopping job ${jobId}:`, err.message)
  }

  workQueueService.cancel(jobId)
  return { ok: true }
}

// ─── Scan-profile migration ────────────────────────────────────────────────

function migrateScanProfiles() {
  try {
    const existingScans = workQueueService.list({ type: 'scan' })
    if (existingScans.length > 0) return

    const profiles = scanProfileRepo.findEnabled()
    let migrated = 0

    for (const profile of profiles) {
      if (!profile.schedule) continue

      try {
        workQueueService.create({
          type: 'scan',
          title: `Scan: ${profile.name}`,
          description: `Migrated from scan profile ${profile.id}`,
          schedule_type: 'recurring',
          cron_expression: scheduleToCron(profile.schedule),
          budget_cap_usd: profile.budget_cap_usd || null,
          config_json: JSON.stringify({
            mode: profile.mode,
            depth: profile.depth,
            config: profile.config_json,
            profile_id: profile.id,
          }),
        })
        migrated++
      } catch (err) {
        console.error(`[Scheduler] Failed to migrate profile "${profile.name}":`, err.message)
      }
    }

    if (migrated > 0) {
      console.log(`[Scheduler] Migrated ${migrated} scan profile(s) to work queue`)
    }
  } catch (err) {
    console.error('[Scheduler] Profile migration error:', err.message)
  }
}

/** Convert simple schedule strings to cron expressions */
function scheduleToCron(schedule) {
  switch (schedule) {
    case 'hourly':  return '0 * * * *'
    case 'daily':   return '0 9 * * *'
    case 'weekly':  return '0 9 * * 1'
    case 'monthly': return '0 9 1 * *'
    default: {
      const minutes = Number(schedule)
      if (!isNaN(minutes) && minutes > 0) return `*/${minutes} * * * *`
      return '0 9 * * *'
    }
  }
}
