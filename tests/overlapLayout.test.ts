// Tests for the overlap-lane assignment used by week / 4-day views.
// Verifies overlapping jobs land in different lanes with correct totalLanes counts.

import { describe, it, expect } from 'vitest'
import { layoutOverlaps } from '../src/features/calendar/overlapLayout'
import type { WorkQueueJob } from '../src/services/WorkQueueService'

function makeJob(id: string, startIso: string, durationMin: number): WorkQueueJob {
  return {
    id,
    type: 'task',
    project_id: null, task_id: null, title: id, description: null,
    priority: 'medium', status: 'queued', schedule_type: 'once',
    cron_expression: null, scheduled_at: startIso, timezone: 'UTC',
    estimated_duration_min: durationMin,
    budget_cap_usd: null, actual_cost_usd: 0, model_override: null,
    notify_on_complete: null, notify_summary: null, config_json: null,
    result_json: null, error: null, retry_count: 0, max_retries: 0,
    last_run_at: null, next_run_at: null, completed_at: null,
    created_at: startIso, updated_at: startIso, created_by: 'test',
    occurrence_id: id, _parent_job_id: null, _virtual: false,
  } as WorkQueueJob
}

describe('layoutOverlaps', () => {
  it('returns empty for empty input', () => {
    expect(layoutOverlaps([])).toEqual([])
  })

  it('single job: lane 0, totalLanes 1', () => {
    const r = layoutOverlaps([makeJob('a', '2026-04-15T09:00:00Z', 60)])
    expect(r).toEqual([{ job: expect.objectContaining({ id: 'a' }), lane: 0, totalLanes: 1 }])
  })

  it('two non-overlapping jobs share lane 0', () => {
    const r = layoutOverlaps([
      makeJob('a', '2026-04-15T09:00:00Z', 60), // 9-10
      makeJob('b', '2026-04-15T10:00:00Z', 60), // 10-11
    ])
    expect(r).toHaveLength(2)
    expect(r[0].lane).toBe(0); expect(r[0].totalLanes).toBe(1)
    expect(r[1].lane).toBe(0); expect(r[1].totalLanes).toBe(1)
  })

  it('two overlapping jobs land in lanes 0 and 1', () => {
    const r = layoutOverlaps([
      makeJob('a', '2026-04-15T09:00:00Z', 60), // 9-10
      makeJob('b', '2026-04-15T09:30:00Z', 60), // 9:30-10:30
    ])
    expect(r).toHaveLength(2)
    const a = r.find((x) => x.job.id === 'a')!
    const b = r.find((x) => x.job.id === 'b')!
    expect([a.lane, b.lane].sort()).toEqual([0, 1])
    expect(a.totalLanes).toBe(2)
    expect(b.totalLanes).toBe(2)
  })

  it('three overlapping jobs use 3 lanes; non-overlapping returns to lane 0', () => {
    const r = layoutOverlaps([
      makeJob('a', '2026-04-15T09:00:00Z', 60), // 9-10
      makeJob('b', '2026-04-15T09:15:00Z', 60), // 9:15-10:15
      makeJob('c', '2026-04-15T09:30:00Z', 60), // 9:30-10:30
      makeJob('d', '2026-04-15T11:00:00Z', 30), // 11-11:30 (no overlap with a/b/c)
    ])
    const lanes: Record<string, number> = {}
    const totals: Record<string, number> = {}
    for (const x of r) { lanes[x.job.id] = x.lane; totals[x.job.id] = x.totalLanes }
    // a/b/c form a 3-lane cluster
    expect(totals.a).toBe(3); expect(totals.b).toBe(3); expect(totals.c).toBe(3)
    expect([lanes.a, lanes.b, lanes.c].sort()).toEqual([0, 1, 2])
    // d is isolated
    expect(lanes.d).toBe(0); expect(totals.d).toBe(1)
  })

  it('treats minute-grain jobs as min 15 min for overlap detection', () => {
    // Two 1-min jobs starting at the same time would naively not overlap;
    // our floor lifts them to 15 min so they do.
    const r = layoutOverlaps([
      makeJob('a', '2026-04-15T09:00:00Z', 1),
      makeJob('b', '2026-04-15T09:05:00Z', 1),
    ])
    const lanes = r.map((x) => x.lane).sort()
    expect(lanes).toEqual([0, 1])
  })
})
