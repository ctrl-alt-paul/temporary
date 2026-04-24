/**
 * Work Queue read paths — `work_queue` row lookups + calendar expansion.
 * No writes. `expandRecurringJobs` is exported for the work-queue test
 * suite (tests/work-queue.test.ts:538) as well as the barrel.
 *
 * @module server/services/workQueue/read
 */

import { getDb } from '../../db/sqlite.js'
import { CronExpressionParser } from 'cron-parser'
import { PRIORITY_ORDER } from './constants.js'

export function getById(id) {
  const db = getDb()
  return db.prepare('SELECT * FROM work_queue WHERE id = ?').get(id) || null
}

export function list({ status, type, projectId, limit = 100, offset = 0 } = {}) {
  const db = getDb()
  const conditions = []
  const params = []

  if (status) {
    const statuses = status.split(',').map(s => s.trim()).filter(Boolean)
    conditions.push(`status IN (${statuses.map(() => '?').join(',')})`)
    params.push(...statuses)
  }
  if (type) {
    conditions.push('type = ?')
    params.push(type)
  }
  if (projectId) {
    conditions.push('project_id = ?')
    params.push(projectId)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  params.push(Number(limit), Number(offset))

  return db.prepare(`SELECT * FROM work_queue ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params)
}

export function getUpcoming(startDate, endDate) {
  const db = getDb()
  // Return ALL jobs relevant to the date range (any status) for calendar display.
  // Includes: scheduled in range, completed in range, and past-due queued/running jobs.
  const jobs = db.prepare(
    `SELECT * FROM work_queue
     WHERE (
       (next_run_at >= ? AND next_run_at <= ?)
       OR (scheduled_at >= ? AND scheduled_at <= ?)
       OR (completed_at >= ? AND completed_at <= ?)
       OR (last_run_at >= ? AND last_run_at <= ?)
       OR (status IN ('queued', 'running') AND next_run_at <= ?)
       OR (schedule_type = 'recurring' AND status IN ('scheduled', 'queued', 'running'))
     )
     ORDER BY COALESCE(next_run_at, scheduled_at, created_at) ASC`
  ).all(startDate, endDate, startDate, endDate, startDate, endDate, startDate, endDate, endDate)

  return expandRecurringJobs(jobs, startDate, endDate)
}

/**
 * Expand recurring jobs into virtual occurrences for a calendar date range.
 * Non-recurring jobs pass through unchanged. Each occurrence carries:
 *   - occurrence_id: stable key for React rendering
 *   - _parent_job_id: the real job id (same as id, kept explicit)
 *   - _virtual: true for generated future occurrences
 */
export function expandRecurringJobs(jobs, startDate, endDate) {
  const result = []
  const rangeStart = new Date(startDate)
  const rangeEnd = new Date(endDate)

  for (const job of jobs) {
    if (job.schedule_type !== 'recurring' || !job.cron_expression) {
      // Non-recurring: pass through with stable occurrence_id
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
      continue
    }

    // For recurring jobs that are cancelled/completed/failed/paused — show as-is (no expansion)
    if (!['scheduled', 'queued', 'running'].includes(job.status)) {
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
      continue
    }

    // The "real" occurrence at next_run_at — always include if it falls in range
    const realTime = job.next_run_at ? new Date(job.next_run_at) : null
    if (realTime && realTime >= rangeStart && realTime <= rangeEnd) {
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
    } else if (realTime && realTime < rangeStart) {
      // Past-due real occurrence (running/queued) — still show it
      result.push({ ...job, occurrence_id: job.id, _parent_job_id: null, _virtual: false })
    }

    // Generate virtual future occurrences from cron within the range
    try {
      const interval = CronExpressionParser.parse(job.cron_expression, {
        tz: job.timezone || 'Australia/Brisbane',
        currentDate: rangeStart,
      })

      let count = 0
      const maxOccurrences = 200 // safety cap
      while (count < maxOccurrences) {
        let next
        try { next = interval.next() } catch { break }
        const nextDate = next.toDate()
        if (nextDate > rangeEnd) break

        // Skip the "real" next_run_at — already added above
        if (realTime && Math.abs(nextDate.getTime() - realTime.getTime()) < 60_000) {
          count++
          continue
        }

        const occurrenceIso = nextDate.toISOString()
        result.push({
          ...job,
          occurrence_id: `${job.id}::occ::${occurrenceIso}`,
          _parent_job_id: job.id,
          _virtual: true,
          // Override time fields to place this occurrence correctly
          next_run_at: occurrenceIso,
          scheduled_at: null,
          // Virtual occurrences are always "scheduled" — not running/completed
          status: 'scheduled',
          // Clear ephemeral fields that belong to the real instance
          last_run_at: null,
          completed_at: null,
          result_json: null,
          error: null,
          actual_cost_usd: 0,
        })
        count++
      }
    } catch {
      // If cron parsing fails, just show the real occurrence (already added above)
    }
  }

  // Sort by occurrence time
  result.sort((a, b) => {
    const timeA = a.next_run_at || a.scheduled_at || a.created_at
    const timeB = b.next_run_at || b.scheduled_at || b.created_at
    return (timeA || '').localeCompare(timeB || '')
  })

  return result
}

export function getRunning() {
  const db = getDb()
  return db.prepare("SELECT * FROM work_queue WHERE status = 'running'").all()
}

export function getDueJobs(nowIso) {
  const db = getDb()
  // scheduled_at is a HARD floor when set — a row is never dispatched before
  // it, even if next_run_at is earlier. Fallback to scheduled_at when
  // next_run_at is null so overdue materialised rows still get picked up.
  // (Overnight Gloworm 2.0 test 2026-04-17 — §04/§09 scheduler-floor fix.)
  const jobs = db.prepare(
    `SELECT * FROM work_queue
     WHERE (scheduled_at IS NULL OR scheduled_at <= ?)
       AND COALESCE(next_run_at, scheduled_at) <= ?
       AND status IN ('queued', 'scheduled')
       AND type != 'block'
     ORDER BY COALESCE(next_run_at, scheduled_at) ASC`
  ).all(nowIso, nowIso)

  // Sort by priority then next_run_at
  return jobs.sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority] ?? 2
    const pb = PRIORITY_ORDER[b.priority] ?? 2
    if (pa !== pb) return pa - pb
    return (a.next_run_at || '').localeCompare(b.next_run_at || '')
  })
}

export function getConflicts(scheduledAtIso, durationMin) {
  const db = getDb()
  const start = new Date(scheduledAtIso)
  const end = new Date(start.getTime() + durationMin * 60_000)

  // Find jobs whose [next_run_at, next_run_at + estimated_duration] overlaps [start, end]
  return db.prepare(
    `SELECT * FROM work_queue
     WHERE status IN ('queued', 'scheduled', 'running')
       AND next_run_at IS NOT NULL
       AND datetime(next_run_at) < datetime(?)
       AND datetime(next_run_at, '+' || estimated_duration_min || ' minutes') > datetime(?)`
  ).all(end.toISOString(), start.toISOString())
}
