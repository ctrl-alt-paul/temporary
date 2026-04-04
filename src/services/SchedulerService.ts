/**
 * Scheduler frontend service — API calls for the scan scheduler.
 */

import { fetchJson } from './apiClient'

export interface SchedulerStatus {
  running: boolean
  monthlySpend: number
  monthlyBudget: number
}

export async function getSchedulerStatus(): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scan-scheduler/status')
}

export async function startScheduler(): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scan-scheduler/start', { method: 'POST' })
}

export async function stopScheduler(): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scan-scheduler/stop', { method: 'POST' })
}

export async function setMonthlyBudget(monthlyBudget: number): Promise<SchedulerStatus> {
  return fetchJson<SchedulerStatus>('/scan-scheduler/budget', {
    method: 'PUT',
    body: JSON.stringify({ monthlyBudget }),
  })
}
