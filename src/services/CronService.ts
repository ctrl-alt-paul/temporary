import gateway from './GatewayService'
import type { CronJob } from '@/types'

export async function listCronJobs(): Promise<{ jobs: CronJob[]; error?: { message: string; code?: string } }> {
  try {
    const result = await gateway.request<{ jobs?: CronJob[] }>('cron.list', {})
    return { jobs: result?.jobs ?? [] }
  } catch (error: any) {
    const serviceError = {
      message: error?.message || 'Failed to list cron jobs',
      code: error?.code,
    }
    console.error('[CronService] Failed to list cron jobs:', serviceError)
    return { jobs: [], error: serviceError }
  }
}

export async function getCronStatus(): Promise<{ status: { enabled: boolean; jobs: number } | null; error?: { message: string; code?: string } }> {
  try {
    const status = await gateway.request<{ enabled: boolean; jobs: number }>('cron.status', {})
    return { status }
  } catch (error: any) {
    const serviceError = {
      message: error?.message || 'Failed to get cron status',
      code: error?.code,
    }
    console.error('[CronService] Failed to get cron status:', serviceError)
    return { status: null, error: serviceError }
  }
}
