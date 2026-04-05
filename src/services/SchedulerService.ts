/**
 * Scheduler frontend service — API calls for the unified scheduler.
 * @deprecated Use WorkQueueService.ts for full scheduler + job management.
 */

import { fetchJson } from './apiClient'

export interface SchedulerStatus {
  running: boolean
  jobCounts: {
    queued: number
    scheduled: number
    running: number
    failed: number
    paused: number
  }
}

export async function getSchedulerStatus(): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scheduler/status')
}

export async function startScheduler(): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scheduler/start', { method: 'POST' })
}

export async function stopScheduler(): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scheduler/stop', { method: 'POST' })
}
