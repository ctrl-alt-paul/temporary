/**
 * Dashboard utility functions — agent enrichment, log formatting, and display helpers.
 * @module utils/dashboardUtils
 */
import type { Agent, Session, LogEntry } from '@/types'

/** Extract the agent ID from a session, falling back to key parsing. */
export function sessionAgentId(session: Session): string {
  if (session.agentId) return session.agentId
  if (session.key?.startsWith('agent:')) return session.key.split(':')[1] ?? ''
  return ''
}

/** Join agents with their active sessions to compute status and token usage. */
export function enrichAgentsWithSessions(agents: Agent[], sessions: Session[]): Agent[] {
  return agents.map((agent) => {
    const agentSessions = sessions.filter((s) => sessionAgentId(s) === agent.id)
    const sessionCount = agentSessions.length
    const hasActive = agentSessions.some((s) => s.status === 'active')
    const hasIdle = agentSessions.some((s) => s.status === 'idle')
    const status: Agent['status'] = hasActive ? 'active' : hasIdle ? 'idle' : 'offline'
    const tokenUsage = agentSessions.reduce(
      (acc, s) => ({
        input: acc.input + (s.tokenUsage?.input ?? 0),
        output: acc.output + (s.tokenUsage?.output ?? 0),
        total: acc.total + (s.tokenUsage?.total ?? 0),
      }),
      { input: 0, output: 0, total: 0 }
    )
    return { ...agent, sessionCount, status, tokenUsage }
  })
}

/** Format a log message, pretty-printing JSON if detected. */
export function formatLogMessage(message: string): string {
  const trimmed = (message ?? '').trim()
  if (!trimmed) return ''
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try { return JSON.stringify(JSON.parse(trimmed), null, 2) } catch { /* not JSON */ }
  }
  return trimmed
}

/** Extract an error message from a structured log string. */
export function extractErrorMessage(msg: string): string {
  const m = msg.match(/errorMessage=(.+?)(?=\s+[a-z]+=|\s*$)/i)
  const s = m?.[1]?.trim()
  return s ? s.replace(/\s+(conn|id)=.*$/i, '').trim() : ''
}

/** Create a one-line summary from a structured log entry. */
export function formatLogSummary(entry: LogEntry): string {
  const msg = (entry.message ?? '').trim()
  if (!msg) return 'No message'
  if (msg.startsWith('Gateway call failed:')) return msg.length > 140 ? `${msg.slice(0, 140)}…` : msg
  const errorMsg = extractErrorMessage(msg)
  const codeMatch = msg.match(/errorCode=(\S+)/i)
  const errorCode = codeMatch?.[1] ?? ''
  const methodMatch = msg.match(/res\s+[✓✗]\s+(\S+)/) || msg.match(/(\w+\.\w+)\s+\d+ms/)
  const method = methodMatch?.[1] ?? ''
  if (errorCode || errorMsg) {
    const parts: string[] = []
    if (method) parts.push(`${method} failed`)
    if (errorCode) parts.push(errorCode)
    if (errorMsg) parts.push(errorMsg)
    return parts.join(' — ')
  }
  if (msg.startsWith('{')) {
    try {
      const obj = JSON.parse(msg) as Record<string, unknown>
      const em = obj.errorMessage != null ? String(obj.errorMessage) : ''
      const ec = obj.errorCode != null ? String(obj.errorCode) : ''
      if (em || ec) return [ec, em].filter(Boolean).join(' — ')
      const inner = obj.message != null ? String(obj.message) : msg.slice(0, 100)
      return inner.length > 120 ? `${inner.slice(0, 120)}…` : inner
    } catch { return msg.length > 120 ? `${msg.slice(0, 120)}…` : msg }
  }
  return msg.length > 120 ? `${msg.slice(0, 120)}…` : msg
}

/** Log level → Tailwind style class mapping. */
export const LOG_LEVEL_STYLES: Record<string, string> = {
  error: 'bg-accent-red/20 text-accent-red border-accent-red/40',
  warn: 'bg-accent-yellow/20 text-accent-yellow border-accent-yellow/40',
  info: 'bg-accent-cyan/20 text-accent-cyan border-accent-cyan/40',
  debug: 'bg-bg-tertiary text-text-tertiary border-border',
}
