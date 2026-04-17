/**
 * @module dex/planCascadeService
 * §09 §8 — cascade shift on task overrun.
 *
 * When a work_queue row completes and it's part of a plan (`plan_id` is
 * set), compute the delta between actual completion time and the planned
 * block_end. If positive (overran), shift all remaining plan rows by the
 * delta. If pack_mode is 'pack-forward' and delta is negative (finished
 * early), also shift remaining rows forward so the plan packs tight.
 *
 * block_end is not a column today (added planning-side only). We derive it
 * from scheduled_at + estimated_duration_min at cascade time.
 *
 * Emits PLAN_DELAYED (for positive delta) or PLAN_PACKED (for pack-forward
 * negative delta). notificationDispatcher rule for plan.delayed already
 * exists; PLAN_PACKED is added in this commit for observability.
 *
 * Spec: docs/dex/phase-e/09-calendar-intelligence.md §8
 */
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import * as settings from './settingsService.js'

/**
 * Handle completion of a work_queue row. If part of a plan and the
 * completion drifted from the planned block_end, shift the remaining rows.
 *
 * @param {string} jobId                              work_queue row id
 * @param {string} [completedAtIso]                   override completion time (default: now)
 * @returns {{status: 'no_plan'|'no_drift'|'cascaded', delta_minutes?: number, rows?: number}}
 */
export function handleJobCompletion(jobId, completedAtIso = null) {
  if (!jobId) throw new Error('handleJobCompletion: jobId required')
  const db = getDb()
  const job = db.prepare('SELECT * FROM work_queue WHERE id = ?').get(jobId)
  if (!job || !job.plan_id) {
    return { status: 'no_plan' }
  }

  // Pipeline-mode plans leave scheduled_at null on every task — there is no
  // cascade math to do, but we still need to promote the next row to queued
  // so the scheduler dispatches it. Separated from scheduled-mode cascade
  // because the two modes are distinct intents (Paul: "schedule from 11am"
  // vs "complete now").
  if (!job.scheduled_at) {
    return promoteNextPipelineRow(job)
  }

  const completedAt = completedAtIso ? new Date(completedAtIso) : new Date()
  const plannedEnd = computePlannedEnd(job)
  if (!plannedEnd) {
    return { status: 'no_plan' }
  }

  const deltaMs = completedAt.getTime() - plannedEnd.getTime()
  const packMode = settings.get('scheduling_pack_mode', 'strict')
  const deltaMinutes = Math.round(deltaMs / 60000)

  // scheduled_at is a hard floor — tasks never pull forward on early finish
  // (Gloworm 2.0 overnight test 2026-04-17 exposed cascade overwriting
  // next_run_at on back-to-back early completions). Overruns still shift
  // the remaining rows to preserve the planned gap. pack-forward is kept as
  // a setting hook but deliberately does nothing on negative delta now.
  const shouldShift = deltaMinutes > 0
  if (!shouldShift) {
    return { status: 'no_drift', delta_minutes: deltaMinutes }
  }

  const rowsToShift = db.prepare(`
    SELECT id, scheduled_at FROM work_queue
    WHERE plan_id = ?
      AND status IN ('queued', 'scheduled')
      AND plan_sequence > ?
    ORDER BY plan_sequence ASC
  `).all(job.plan_id, job.plan_sequence ?? -1)

  if (rowsToShift.length === 0) {
    return { status: 'no_drift', delta_minutes: deltaMinutes }
  }

  const updateStmt = db.prepare(`
    UPDATE work_queue
      SET scheduled_at = ?,
          next_run_at = ?,
          updated_at = datetime('now')
      WHERE id = ?
  `)

  db.transaction(() => {
    for (const row of rowsToShift) {
      const baseMs = row.scheduled_at ? new Date(row.scheduled_at).getTime() : Date.now()
      const shifted = new Date(baseMs + deltaMs).toISOString()
      updateStmt.run(shifted, shifted, row.id)
    }
  })()

  const eventType = deltaMinutes > 0 ? 'PLAN_DELAYED' : 'PLAN_PACKED'
  logAudit(
    db,
    eventType,
    'dex_plan',
    job.plan_id,
    job.project_id || null,
    `Plan ${deltaMinutes > 0 ? 'delayed' : 'packed forward'}: ${rowsToShift.length} rows shifted by ${deltaMinutes >= 0 ? '+' : ''}${deltaMinutes}m (task "${job.title}" ${deltaMinutes > 0 ? 'overran' : 'finished early'})`,
    {
      delta_minutes: deltaMinutes,
      delta_min: deltaMinutes,
      rows: rowsToShift.length,
      trigger_job_id: jobId,
      task_title: job.title,
      pack_mode: packMode,
    },
    'dex',
  )

  return { status: 'cascaded', delta_minutes: deltaMinutes, rows: rowsToShift.length }
}

function computePlannedEnd(job) {
  if (!job.scheduled_at) return null
  const durationMin = job.estimated_duration_min ?? 30
  return new Date(new Date(job.scheduled_at).getTime() + durationMin * 60 * 1000)
}

/**
 * For pipeline-mode plans (no scheduled_at), find the next plan row and
 * flip it to queued with next_run_at=now. The row may be status='scheduled'
 * (materialised but waiting) or 'paused' (user pressed pause); we only
 * promote queued/scheduled, not paused.
 */
function promoteNextPipelineRow(triggerJob) {
  const db = getDb()
  const nextRow = db.prepare(`
    SELECT id FROM work_queue
    WHERE plan_id = ?
      AND plan_sequence > ?
      AND status IN ('queued', 'scheduled')
    ORDER BY plan_sequence ASC
    LIMIT 1
  `).get(triggerJob.plan_id, triggerJob.plan_sequence ?? -1)

  if (!nextRow) {
    return { status: 'no_drift', delta_minutes: 0 }
  }

  const now = new Date().toISOString()
  db.prepare(`
    UPDATE work_queue
      SET status = 'queued',
          next_run_at = ?,
          updated_at = datetime('now')
      WHERE id = ?
  `).run(now, nextRow.id)

  return { status: 'pipeline_promoted', promoted_id: nextRow.id }
}

export const __test__ = { computePlannedEnd, promoteNextPipelineRow }
