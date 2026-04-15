/**
 * usePulseMetrics — single source for the four metrics rendered in the
 * Calendar pulse strip (and later, Dex HQ pulse strip): running count,
 * approvals waiting, highest credits utilisation %, failures today.
 *
 * Designed so the four numbers in the strip never disagree with each other
 * across components — fetched once, shared via React Query cache.
 *
 * @module hooks/usePulseMetrics
 */
import { useQuery } from '@tanstack/react-query'
import { getRunningJobs, listJobs } from '@/services/WorkQueueService'
import { useCreditsStatus } from './useCreditsStatus'

export interface PulseMetrics {
  /** Number of work_queue jobs currently running. */
  running: number
  /** Number of items awaiting CEO decision. Phase A: always 0 (Dex HQ approvals not built). */
  approvals: number
  /** Highest utilisation across all provider windows (0–100), or null if unknown. */
  creditsPct: number | null
  /** Failed-status jobs whose latest run started today (Brisbane local). */
  failuresToday: number
  /** True while initial load in flight. */
  isLoading: boolean
}

/** Lower-bound start of "today" as ISO. Server-local — Phase B switches to explicit Brisbane TZ. */
function startOfToday(): string {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString()
}

/**
 * Fetches all four pulse metrics with sensible polling intervals.
 * Each surface that wants the strip calls this — React Query dedupes.
 */
export function usePulseMetrics(): PulseMetrics {
  const runningQ = useQuery({
    queryKey: ['work-queue-running'],
    queryFn: getRunningJobs,
    refetchInterval: 5_000,
  })
  const failedQ = useQuery({
    queryKey: ['work-queue-jobs', 'failed'],
    queryFn: () => listJobs({ status: 'failed' }),
    refetchInterval: 30_000,
  })
  const credits = useCreditsStatus()

  // Failures today: filter failed jobs to ones with a last_run_at on or after today's start.
  const todayStart = startOfToday()
  const failuresToday = (failedQ.data?.jobs ?? []).filter((j) => {
    if (!j.last_run_at) return false
    return new Date(j.last_run_at).toISOString() >= todayStart
  }).length

  // Highest credits utilisation across all provider windows.
  // Walks the multi-provider payload defensively (any provider may be absent).
  const creditsPct = credits ? maxUtilisation(credits) : null

  return {
    running: runningQ.data?.jobs?.length ?? 0,
    approvals: 0, // Phase B wires this to dex_approvals / notifications-with-actions
    creditsPct,
    failuresToday,
    isLoading: runningQ.isLoading || failedQ.isLoading,
  }
}

/**
 * Walk the multi-provider credits overview and return the highest window
 * utilisation percentage. Returns null if no provider exposes utilisation.
 */
function maxUtilisation(credits: unknown): number | null {
  if (!credits || typeof credits !== 'object') return null
  let max: number | null = null
  for (const provider of Object.values(credits as Record<string, unknown>)) {
    if (!provider || typeof provider !== 'object') continue
    const windows = (provider as { windows?: Array<{ utilization?: number | null }> }).windows
    if (!Array.isArray(windows)) continue
    for (const w of windows) {
      const u = w?.utilization
      if (typeof u !== 'number' || !Number.isFinite(u)) continue
      if (max == null || u > max) max = u
    }
  }
  return max
}
