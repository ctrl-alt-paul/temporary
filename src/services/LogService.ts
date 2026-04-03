import gateway from './GatewayService'
import type { LogEntry } from '@/types'

// Gateway logs.tail returns { file, cursor, size, lines: [...] }; OpenClaw lines use "0","1" for message parts, _meta.logLevelName, time
interface LogLineRaw {
  timestamp?: string
  time?: string
  date?: string
  level?: string
  subsystem?: string
  message?: string
  '0'?: string
  '1'?: string
  _meta?: { date?: string; logLevelName?: string; name?: string; [key: string]: unknown }
  [key: string]: unknown
}

function pickTimestamp(raw: LogLineRaw): string {
  const v = raw.timestamp ?? raw.time ?? raw.date ?? raw._meta?.date
  return typeof v === 'string' ? v : ''
}

function pickLevel(raw: LogLineRaw): LogEntry['level'] {
  const v = (raw.level ?? raw._meta?.logLevelName ?? 'info') as string
  const lower = String(v).toLowerCase()
  return ['debug', 'info', 'warn', 'error'].includes(lower) ? (lower as LogEntry['level']) : 'info'
}

// Primary message: gateway uses "1" (detail line) or "0" (e.g. "Gateway call failed: ...")
function pickMessage(raw: LogLineRaw, fallback: string): string {
  const one = raw['1']
  const zero = raw['0']
  if (typeof one === 'string' && one.trim()) return one
  if (typeof zero === 'string' && zero.trim()) return zero
  if (raw.message != null) return String(raw.message)
  return fallback
}

// Subsystem from _meta.name or from "0" if it's JSON like {"subsystem":"gateway/ws"}
function pickSubsystem(raw: LogLineRaw): string {
  if (typeof raw.subsystem === 'string' && raw.subsystem) return raw.subsystem
  const name = raw._meta?.name
  if (typeof name === 'string') {
    const t = name.trim()
    if (t.startsWith('{')) {
      try {
        const o = JSON.parse(t) as { subsystem?: string }
        return typeof o.subsystem === 'string' ? o.subsystem : name
      } catch {
        return name
      }
    }
    return name
  }
  const zero = raw['0']
  if (typeof zero === 'string' && zero.trim().startsWith('{')) {
    try {
      const o = JSON.parse(zero) as { subsystem?: string }
      return typeof o.subsystem === 'string' ? o.subsystem : ''
    } catch {
      return ''
    }
  }
  return ''
}

function lineToEntry(line: string | LogLineRaw): LogEntry {
  if (typeof line === 'string') {
    const trimmed = line.trim()
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const obj = JSON.parse(trimmed) as LogLineRaw
        return {
          timestamp: pickTimestamp(obj),
          level: pickLevel(obj),
          subsystem: pickSubsystem(obj),
          message: pickMessage(obj, trimmed),
          raw: trimmed,
        }
      } catch {
        return { timestamp: '', level: 'info', subsystem: '', message: line, raw: line }
      }
    }
    return { timestamp: '', level: 'info', subsystem: '', message: line, raw: line }
  }
  const raw = JSON.stringify(line)
  return {
    timestamp: pickTimestamp(line),
    level: pickLevel(line),
    subsystem: pickSubsystem(line),
    message: pickMessage(line, String(line.message ?? '')),
    raw,
  }
}

export async function tailLogs(lines: number = 50, _filter?: { level?: string }): Promise<{ entries: LogEntry[]; error?: { message: string; code?: string } }> {
  try {
    const result = await gateway.request<{ file?: string; cursor?: unknown; size?: number; lines?: (string | LogLineRaw)[] }>('logs.tail', {})
    const rawLines = result?.lines ?? []
    const entries = rawLines.map(lineToEntry)
    const trimmed = lines > 0 ? entries.slice(-lines) : entries
    return { entries: trimmed }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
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
