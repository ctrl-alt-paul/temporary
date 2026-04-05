/**
 * Scheduler frontend service — API calls for the unified scheduler.
 * For full job management, use WorkQueueService.ts.
 */

import { fetchJson } from './apiClient'

export interface SchedulerStatus {
  running: boolean
  monthlySpend: number
  monthlyBudget: number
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

export async function setMonthlyBudget(budget: number): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scheduler/budget', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ monthlyBudget: budget }),
  })
}
