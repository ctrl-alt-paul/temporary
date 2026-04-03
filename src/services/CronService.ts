import gateway from './GatewayService'
import type { CronJob } from '@/types'

export async function listCronJobs(): Promise<{ jobs: CronJob[]; error?: { message: string; code?: string } }> {
  try {
    const result = await gateway.request<{ jobs?: CronJob[] }>('cron.list', {})
    return { jobs: result?.jobs ?? [] }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[CronService] Failed to list cron jobs:', serviceError)
    return { jobs: [], error: serviceError }
  }
}

export async function getCronStatus(): Promise<{ status: { enabled: boolean; jobs: number } | null; error?: { message: string; code?: string } }> {
  try {
    const status = await gateway.request<{ enabled: boolean; jobs: number }>('cron.status', {})
    return { status }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[CronService] Failed to get cron status:', serviceError)
    return { status: null, error: serviceError }
  }
}
