// Plan-row safety gate for scheduled work_queue rows.
//
// checkPlanGate(job) — returns null (dispatch allowed) or { reason, deferable }
// handleBlock(job, block) — carries out the reschedule/pause response when the
// gate returned a non-null block. Extracted from the 70-line inline section
// inside tick() so tick stays scannable.

import { getDb } from '../../db/sqlite.js'
import { emitNotification } from '../../utils/notifications.js'
import * as workQueueService from '../workQueueService.js'
import * as jobRunLogService from '../jobRunLogService.js'

/**
 * Safety gate for plan-materialised work_queue rows (type=task + plan_id).
 * Returns null to allow dispatch, or {reason, deferable} to defer. Three guards:
 *
 *  1. Task stage must match project.stage. If project is BEHIND the task's
 *     stage, the gate hasn't opened yet — defer. If project is AHEAD, the
 *     row is stale (e.g. CEO sent the stage back); skip.
 *  2. The predecessor plan row (by plan_sequence - 1) must exist AND the
 *     predecessor TASK must be status='done'.
 *
 * Concern #002 fix (2026-04-20): we used to gate on the predecessor's
 * work_queue.status as well. That flag can drift on retry (row stays 'failed'
 * even after tasks.status flips to 'done'), which silently paused every
 * downstream plan row. tasks.status is the canonical completion signal;
 * work_queue.status is operational and no longer gates dispatch. We still
 * fall back to wq_status when the predecessor row isn't linked to a task
 * (defensive — today every plan chain is all task rows).
 *
 * Gloworm 2.3 exposed the consequence of running without these guards: the
 * scheduler dispatched design→build→test tasks in 15-min increments while
 * none of the deliverables were approved and the stage was still 'build'.
 *
 * @param {Object} job work_queue row
 * @returns {null | {reason: string, deferable: boolean}}
 */
export function checkPlanGate(job) {
  const db = getDb()

  const project = db.prepare('SELECT stage FROM projects WHERE id = ?').get(job.project_id)
  const task = db.prepare('SELECT stage, status FROM tasks WHERE id = ?').get(job.task_id)
  if (!project || !task) return null

  const stageOrder = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
  const projectIdx = stageOrder.indexOf(project.stage)
  const taskIdx = stageOrder.indexOf(task.stage)

  if (taskIdx === -1 || projectIdx === -1) return null

  if (projectIdx < taskIdx) {
    return {
      reason: `stage_gate_not_open: project at "${project.stage}", task needs "${task.stage}"`,
      deferable: true,
    }
  }
  if (projectIdx > taskIdx) {
    // L5 — QA-generated fix tasks (qa_fix_of set) are allowed to dispatch
    // even when project.stage has advanced past task.stage. processQaCompletion
    // creates these at stage='build' while the project stays at stage='test',
    // and checkPlanGate would otherwise cancel them as stage_already_past.
    // The marker column is the explicit signal that the backwards-step is
    // legitimate (concern #001b non-destructive rollback).
    if (job.task_id) {
      const taskRow = db.prepare('SELECT qa_fix_of FROM tasks WHERE id = ?').get(job.task_id)
      if (taskRow?.qa_fix_of) return null
    }
    return {
      reason: `stage_already_past: project at "${project.stage}", task was for "${task.stage}"`,
      deferable: false,
    }
  }

  // Predecessor checks — only if this row has a plan_sequence > 0.
  if (job.plan_sequence != null && job.plan_sequence > 0 && job.plan_id) {
    const prev = db.prepare(
      `SELECT wq.status as wq_status, t.status as t_status, wq.title
       FROM work_queue wq
       LEFT JOIN tasks t ON t.id = wq.task_id
       WHERE wq.plan_id = ? AND wq.plan_sequence = ?`,
    ).get(job.plan_id, job.plan_sequence - 1)
    if (prev) {
      if (prev.t_status) {
        // Task-linked predecessor: trust tasks.status (concern #002).
        // 'review' = deliverable pending approval; other non-done states = still working.
        if (prev.t_status === 'review') {
          return {
            reason: `predecessor_deliverable_not_approved: prior task "${prev.title}" is "${prev.t_status}"`,
            deferable: true,
          }
        }
        if (prev.t_status !== 'done') {
          return {
            reason: `predecessor_not_completed: prior task "${prev.title}" is "${prev.t_status}"`,
            deferable: true,
          }
        }
      } else if (prev.wq_status !== 'completed') {
        // No task row (shouldn't happen in plan chains today — defensive).
        return {
          reason: `predecessor_not_completed: prior row "${prev.title}" is "${prev.wq_status}"`,
          deferable: true,
        }
      }
    }
  }

  return null
}

/**
 * Response when checkPlanGate returned a non-null block. Per Paul's rule
 * (Gloworm 2.3 retro):
 *   - non-deferable blocks → cancel the row + log cancelled run.
 *   - deferable, within reschedule budget → push scheduled_at + next_run_at
 *     forward by project.reschedule_buffer_min (default 30), bump attempts,
 *     fire a one-time notification on the first block.
 *   - deferable, budget exhausted → PAUSE this row + all later plan siblings
 *     so they stop firing; CEO resumes manually.
 *
 * @param {Object} job work_queue row (includes reschedule_attempts, error, etc.)
 * @param {{reason: string, deferable: boolean}} block result from checkPlanGate
 */
export function handleBlock(job, block) {
  console.log(`[Scheduler] Gate-deferring "${job.title}" (attempt ${(job.reschedule_attempts || 0) + 1}): ${block.reason}`)

  if (!block.deferable) {
    workQueueService.cancel(job.id)
    jobRunLogService.create({ job_id: job.id, status: 'cancelled', started_at: new Date().toISOString() })
    return
  }

  const db = getDb()
  const proj = db.prepare(
    'SELECT reschedule_buffer_min, max_reschedule_attempts FROM projects WHERE id = ?',
  ).get(job.project_id) || {}
  const bufferMin = proj.reschedule_buffer_min ?? 30
  const maxAttempts = proj.max_reschedule_attempts ?? 2
  const attempts = (job.reschedule_attempts || 0) + 1
  const firstBlock = job.error !== block.reason

  if (attempts > maxAttempts) {
    // Pause this row + all later plan siblings. Scheduler skips paused rows
    // naturally (status IN queued|scheduled in getDueJobs).
    const paused = db.prepare(
      `UPDATE work_queue
         SET status = 'paused',
             error = ?,
             updated_at = datetime('now')
       WHERE plan_id = ?
         AND status IN ('queued', 'scheduled')
         AND (id = ? OR plan_sequence >= ?)`,
    ).run(
      `paused: ${block.reason} (after ${maxAttempts} reschedules)`,
      job.plan_id, job.id, job.plan_sequence ?? -1,
    )
    emitNotification({
      type: 'plan.paused_reschedule_exhausted',
      severity: 'warn',
      title: 'Plan paused — reschedule attempts exhausted',
      message: `"${job.title}" was deferred ${maxAttempts} times because ${block.reason.replace(/_/g, ' ')}. Paused this row + ${paused.changes - 1} downstream rows. Resume when the upstream gate opens.`,
      project_id: job.project_id,
    })
    return
  }

  // Shift scheduled_at + next_run_at forward by the buffer, bump attempts,
  // record the reason.
  const now = Date.now()
  const originalScheduled = job.scheduled_at ? new Date(job.scheduled_at).getTime() : now
  const nextSlot = Math.max(originalScheduled, now) + bufferMin * 60 * 1000
  const nextIso = new Date(nextSlot).toISOString()
  db.prepare(
    `UPDATE work_queue
       SET scheduled_at = ?,
           next_run_at = ?,
           reschedule_attempts = ?,
           error = ?,
           updated_at = datetime('now')
     WHERE id = ?`,
  ).run(nextIso, nextIso, attempts, block.reason, job.id)

  if (firstBlock) {
    emitNotification({
      type: 'task.gate_waiting',
      severity: 'warn',
      title: `Task rescheduled waiting on stage gate`,
      message: `"${job.title}" deferred by ${bufferMin} min (${block.reason.replace(/_/g, ' ')}). Attempt ${attempts}/${maxAttempts}.`,
      project_id: job.project_id,
    })
  }
}
