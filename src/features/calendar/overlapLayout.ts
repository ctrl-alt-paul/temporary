/**
 * Greedy lane assignment so overlapping jobs render side-by-side in a day column
 * instead of stacking on top of each other. Each "lane" is a horizontal sub-column
 * within the day; jobs that don't overlap can share a lane.
 *
 * Standard interval scheduling pattern: sort by start, place each job in the
 * lowest-numbered lane whose previous occupant has already ended.
 *
 * @module features/calendar/overlapLayout
 */

import type { WorkQueueJob } from '@/services/WorkQueueService'
import { getJobTime } from './calendarUtils'

export interface LaidOutJob {
  job: WorkQueueJob
  /** 0-indexed lane within this day column. */
  lane: number
  /** Total lanes used in this overlap cluster — drives width calculation. */
  totalLanes: number
}

interface IntervalRecord {
  start: number
  end: number
}

/** Compute job's effective time interval in ms. Uses scheduled time + duration_min, with a minimum-render floor. */
function jobInterval(job: WorkQueueJob, minRenderMin: number): IntervalRecord {
  const start = getJobTime(job).getTime()
  const durationMin = Math.max(job.estimated_duration_min || 30, minRenderMin)
  return { start, end: start + durationMin * 60_000 }
}

/**
 * Assign each job to a lane. Overlapping jobs land in different lanes. Jobs
 * within the same overlap cluster share a totalLanes count so they render
 * with equal width.
 *
 * @param jobs Day's jobs (any order — function sorts internally)
 * @param minRenderMin Minimum minutes a block visually occupies for overlap detection.
 *   Tiny jobs (e.g. 1-min) get treated as larger so they don't stack invisibly.
 *   Default 15.
 */
export function layoutOverlaps(jobs: WorkQueueJob[], minRenderMin: number = 15): LaidOutJob[] {
  if (jobs.length === 0) return []

  // Sort by start (then by duration desc as a tiebreaker so longer jobs anchor first)
  const sorted = [...jobs].sort((a, b) => {
    const ai = jobInterval(a, minRenderMin)
    const bi = jobInterval(b, minRenderMin)
    if (ai.start !== bi.start) return ai.start - bi.start
    return (bi.end - bi.start) - (ai.end - ai.start)
  })

  // Walk jobs assigning lanes greedily. Track lane end-times so we know when a lane is free.
  const laneEnds: number[] = [] // index = lane, value = ms when lane becomes free
  const assignments: { job: WorkQueueJob; lane: number; interval: IntervalRecord }[] = []

  for (const job of sorted) {
    const iv = jobInterval(job, minRenderMin)
    let lane = laneEnds.findIndex((endMs) => endMs <= iv.start)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(iv.end)
    } else {
      laneEnds[lane] = iv.end
    }
    assignments.push({ job, lane, interval: iv })
  }

  // Compute totalLanes per cluster: a cluster is a connected set of overlapping jobs.
  // Walk again; for each job, look forward+backward to find the max lane in its cluster.
  const result: LaidOutJob[] = []
  for (let i = 0; i < assignments.length; i += 1) {
    const a = assignments[i]
    let clusterMaxLane = a.lane
    // Look at neighbours that could overlap (any whose interval intersects)
    for (let j = 0; j < assignments.length; j += 1) {
      if (i === j) continue
      const b = assignments[j]
      if (b.interval.start < a.interval.end && b.interval.end > a.interval.start) {
        if (b.lane > clusterMaxLane) clusterMaxLane = b.lane
      }
    }
    result.push({ job: a.job, lane: a.lane, totalLanes: clusterMaxLane + 1 })
  }
  return result
}

/**
 * Second-pass layout helper: given each block's natural (time-based) top and
 * rendered height, push subsequent blocks in the same lane DOWN so they
 * don't overlap inflated running blocks. Returns per-block {top, height}
 * overrides keyed by job id.
 *
 * Running blocks get a min-height in WeekView/FourDayView so meta + progress
 * stay readable. That inflation extends a running block below its
 * time-based end and overlapped the next scheduled block — Gloworm 2.1
 * CEO report: "when a task starts, it correctly expands to show details,
 * but it needs to also push any scheduled jobs below it down".
 *
 * @param blocks  ordered by top (ascending)
 * @returns Map<id, adjustedTop>
 */
export function pushDownForInflated(
  blocks: Array<{ id: string; lane: number; top: number; height: number }>,
): Map<string, number> {
  const shifted = new Map<string, number>()
  // Track the bottom edge currently occupied per lane.
  const laneBottoms = new Map<number, number>()
  const ordered = [...blocks].sort((a, b) => a.top - b.top)
  for (const b of ordered) {
    const priorBottom = laneBottoms.get(b.lane) ?? 0
    const adjustedTop = Math.max(b.top, priorBottom)
    shifted.set(b.id, adjustedTop)
    laneBottoms.set(b.lane, adjustedTop + b.height)
  }
  return shifted
}
