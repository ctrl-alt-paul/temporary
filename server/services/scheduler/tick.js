// Scheduler 60-second tick. Pulls due work_queue rows, enforces the
// per-job budget cap + the unified budget gate, runs the plan-row safety
// gate, and hands survivors to dispatch.executeJob. Anything rejected
// by the plan gate is routed to planGate.handleBlock for reschedule/pause.

import * as workQueueService from '../workQueueService.js'
import * as jobRunLogService from '../jobRunLogService.js'
import { checkPlanGate, handleBlock } from './planGate.js'
import { executeJob } from './dispatch.js'

const MAX_CONCURRENT = 2

export async function tick() {
  try {
    const now = new Date().toISOString()
    const dueJobs = workQueueService.getDueJobs(now)

    for (const job of dueJobs) {
      const runningCount = workQueueService.getRunning().length
      if (runningCount >= MAX_CONCURRENT) {
        console.log('[Scheduler] At max concurrency, deferring remaining jobs')
        break
      }

      // Budget pre-flight (per-job cap)
      if (job.budget_cap_usd) {
        const recentRuns = jobRunLogService.getRecent(job.id, 3)
        if (recentRuns.length > 0) {
          const avgCost = recentRuns.reduce((sum, r) => sum + (r.actual_cost_usd || 0), 0) / recentRuns.length
          if (avgCost > job.budget_cap_usd * 1.2) {
            console.log(`[Scheduler] Job "${job.title}" avg cost ($${avgCost.toFixed(2)}) exceeds 120% of cap ($${job.budget_cap_usd}), auto-pausing`)
            workQueueService.pause(job.id)
            continue
          }
        }
      }

      // Budget gate (Phase B / task #39) — routes through the unified
      // budgetGateService. Supersedes the hardcoded monthlyBudget path;
      // the seed row in migration 063 preserves the $10/month behaviour.
      // In bootstrap period (first 7 days of snapshots), the gate returns
      // 'allow' unconditionally so thin data doesn't wedge the scheduler.
      const gate = await (await import('../dex/gates/budgetGate.js')).check('run_job', {
        projectId: job.project_id || null,
        mode: 'manual',  // scheduler-initiated jobs — not Dex autonomy
      })
      if (gate.action === 'stop') {
        console.log(`[Scheduler] Budget gate STOP (${gate.reason}), skipping "${job.title}"`)
        continue
      }
      if (gate.action === 'approve-first') {
        console.log(`[Scheduler] Budget gate wants approval for "${job.title}" — skipping until CEO resumes`)
        continue
      }

      // Orphan task check
      if (job.type === 'task' && !job.task_id) {
        console.log(`[Scheduler] Job "${job.title}" is type=task but has no task_id, auto-cancelling`)
        jobRunLogService.create({ job_id: job.id, status: 'cancelled', started_at: new Date().toISOString() })
        workQueueService.markFailed(job.id, 'Auto-cancelled: task_id is null')
        continue
      }

      // Plan-row safety gate (Gloworm 2.3).
      if (job.type === 'task' && job.task_id && job.plan_id) {
        const block = checkPlanGate(job)
        if (block) {
          handleBlock(job, block)
          continue
        }
      }

      await executeJob(job)
    }
  } catch (err) {
    console.error('[Scheduler] Tick error:', err.message)
  }
}
