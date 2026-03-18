import gateway from './GatewayService'
import type { LogEntry } from '@/types'

// Gateway logs.tail: pass no params (OpenClaw rejects 'lines' and 'sinceMs'); trim client-side if needed
export async function tailLogs(lines: number = 50, _filter?: { level?: string }): Promise<{ entries: LogEntry[]; error?: { message: string; code?: string } }> {
  try {
    const result = await gateway.request<{ entries?: LogEntry[] }>('logs.tail', {})
    const entries = result?.entries ?? []
    const trimmed = lines > 0 ? entries.slice(-lines) : entries
    return { entries: trimmed }
  } catch (error: any) {
    const serviceError = {
      message: error?.message || 'Failed to tail logs',
      code: error?.code,
    }
    console.error('[LogService] Failed to tail logs:', serviceError)
    return { entries: [], error: serviceError }
  }
}

export function subscribeToLogs(callback: (entry: LogEntry) => void): () => void {
  const handler = (event: { event: string; payload?: LogEntry }) => {
    if (event.event === 'log' && event.payload) {
      callback(event.payload)
    }
  }

  return gateway.onEvent(handler as never)
}
