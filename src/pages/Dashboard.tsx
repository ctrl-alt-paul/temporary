import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardHeader, CardContent, CardTitle, Badge, CardSkeleton } from '@/components/ui'
import { Users, Clock, Activity, AlertCircle, Terminal, Zap, WifiOff, ChevronDown, ChevronRight, Copy, Check } from 'lucide-react'
import { getAgents, listSessions, listCronJobs, tailLogs, formatTime, formatDateTime } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Agent, Session, CronJob, LogEntry } from '@/types'

// Derive agentId from session when gateway omits it (e.g. key "agent:main:main" -> agentId "main")
function sessionAgentId(session: Session): string {
  if (session.agentId) return session.agentId
  if (session.key?.startsWith('agent:')) return session.key.split(':')[1] ?? ''
  return ''
}

// Derive agent session count, status, and token usage from sessions (gateway agents.list does not return these)
function enrichAgentsWithSessions(agents: Agent[], sessions: Session[]): Agent[] {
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

function formatTokens(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
  return value.toString()
}

// Pretty-print JSON log messages for legibility; fallback to raw string
function formatLogMessage(message: string): string {
  const trimmed = (message ?? '').trim()
  if (!trimmed) return ''
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2)
    } catch {
      // not valid JSON, show as-is
    }
  }
  return trimmed
}

// Extract errorMessage from gateway format: "… errorMessage=Either key, sessionId… conn=…" or "… errorMessage=…"
function extractErrorMessage(msg: string): string {
  const m = msg.match(/errorMessage=(.+?)(?=\s+[a-z]+=|\s*$)/i)
  const s = m?.[1]?.trim()
  return s ? s.replace(/\s+(conn|id)=.*$/i, '').trim() : ''
}

// One-line human-readable summary; handles gateway "0"/"1" message format and errorMessage= / "Gateway call failed:"
function formatLogSummary(entry: LogEntry): string {
  const msg = (entry.message ?? '').trim()
  if (!msg) return 'No message'
  // Already human: "Gateway call failed: ..."
  if (msg.startsWith('Gateway call failed:')) return msg.length > 140 ? `${msg.slice(0, 140)}…` : msg
  // Gateway line with errorCode= / errorMessage= (e.g. "⇄ res ✗ sessions.resolve 1ms errorCode=INVALID_REQUEST errorMessage=...")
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
  // JSON blob (legacy)
  if (msg.startsWith('{')) {
    try {
      const obj = JSON.parse(msg) as Record<string, unknown>
      const em = obj.errorMessage != null ? String(obj.errorMessage) : ''
      const ec = obj.errorCode != null ? String(obj.errorCode) : ''
      if (em || ec) return [ec, em].filter(Boolean).join(' — ')
      const inner = obj.message != null ? String(obj.message) : msg.slice(0, 100)
      return inner.length > 120 ? `${inner.slice(0, 120)}…` : inner
    } catch {
      return msg.length > 120 ? `${msg.slice(0, 120)}…` : msg
    }
  }
  return msg.length > 120 ? `${msg.slice(0, 120)}…` : msg
}

// Shared level styling so INFO/ERROR etc. are clearly identified
const LOG_LEVEL_STYLES: Record<string, string> = {
  error: 'bg-accent-red/20 text-accent-red border-accent-red/40',
  warn: 'bg-accent-yellow/20 text-accent-yellow border-accent-yellow/40',
  info: 'bg-accent-cyan/20 text-accent-cyan border-accent-cyan/40',
  debug: 'bg-bg-tertiary text-text-tertiary border-border',
}

// Single log row: date/time, level badge, subsystem, summary; expand to show full message. Used by Gateway Logs and Issues.
function LogEntryRow({
  log,
  isExpanded,
  onToggle,
}: {
  log: LogEntry
  isExpanded: boolean
  onToggle: () => void
}) {
  const [copied, setCopied] = useState(false)
  const level = (log.level ?? 'info') as keyof typeof LOG_LEVEL_STYLES
  const levelStyle = LOG_LEVEL_STYLES[level] ?? LOG_LEVEL_STYLES.info
  const dateTime = formatDateTime(log.timestamp ?? '') || formatTime(log.timestamp) || '—'
  const summary = formatLogSummary(log)

  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const raw = log.raw ?? log.message ?? ''
    if (!raw) return
    const text = formatLogMessage(raw)
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <div className="w-full min-w-0 border-b border-border last:border-b-0">
      <div className="flex items-stretch w-full min-w-0">
        <button
          type="button"
          onClick={onToggle}
          className="flex-1 min-w-0 text-left px-4 py-2 hover:bg-bg-tertiary/50 cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:ring-inset"
        >
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="shrink-0 text-text-tertiary" aria-hidden="true">
              {isExpanded ? <ChevronDown className="w-3.5 h-3.5 inline" /> : <ChevronRight className="w-3.5 h-3.5 inline" />}
            </span>
            <span className="shrink-0 font-medium text-text-primary" title={log.timestamp || undefined}>
              {dateTime}
            </span>
            <span className={`shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold border ${levelStyle}`}>
              {(level ?? 'info').toUpperCase()}
            </span>
            {log.subsystem && (
              <span className="shrink-0 text-text-tertiary text-xs">{log.subsystem}</span>
            )}
          </div>
          <p className="mt-1 text-text-secondary break-words w-full min-w-0 text-xs">{summary}</p>
        </button>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Copied' : 'Copy log to clipboard'}
          title={copied ? 'Copied' : 'Copy log to clipboard'}
          className="shrink-0 flex items-center justify-center px-3 text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary/50 focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:ring-inset"
        >
          {copied ? <Check className="w-4 h-4 text-accent-green" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
      {isExpanded && (
        <div className="w-full min-w-0 overflow-auto max-h-64 rounded border border-border bg-bg-tertiary/50 px-4 py-2 mb-2 font-mono text-xs">
          <pre className="whitespace-pre-wrap break-words text-text-secondary min-w-0">
            {formatLogMessage(log.raw ?? log.message ?? '') || '—'}
          </pre>
        </div>
      )}
    </div>
  )
}

function AgentOverview({ agents, error }: { agents: Agent[]; error?: any }) {
  const active = agents.filter((a) => a.status === 'active').length
  const idle = agents.filter((a) => a.status === 'idle').length
  const offline = agents.filter((a) => a.status === 'offline').length

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 bg-accent-cyan/20 rounded-lg">
          <Users className="w-5 h-5 text-accent-cyan" />
        </div>
        <div>
          <p className="text-2xl font-semibold text-text-primary">{agents.length}</p>
          <p className="text-xs text-text-tertiary">Total Agents</p>
        </div>
      </div>
      {error && (
        <div className="flex items-center gap-2 text-xs text-accent-red mb-2">
          <WifiOff className="w-3 h-3" />
          {error.message}
        </div>
      )}
      <div className="flex gap-4 text-sm">
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-accent-green" />
          <span className="text-text-secondary">{active} active</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-accent-yellow" />
          <span className="text-text-secondary">{idle} idle</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-text-tertiary" />
          <span className="text-text-secondary">{offline} offline</span>
        </div>
      </div>
    </Card>
  )
}

function TokenUsage({ agents }: { agents: Agent[] }) {
  const totalInput = agents.reduce((sum, a) => sum + (a.tokenUsage?.input ?? 0), 0)
  const totalOutput = agents.reduce((sum, a) => sum + (a.tokenUsage?.output ?? 0), 0)
  const total = totalInput + totalOutput

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 bg-accent-purple/20 rounded-lg">
          <Zap className="w-5 h-5 text-accent-purple" />
        </div>
        <div>
          <p className="text-2xl font-semibold text-text-primary">{formatTokens(total)}</p>
          <p className="text-xs text-text-tertiary">Total Tokens</p>
        </div>
      </div>
      <div className="space-y-2 text-sm">
        <div className="flex justify-between">
          <span className="text-text-tertiary">Input</span>
          <span className="text-text-secondary">{formatTokens(totalInput)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-text-tertiary">Output</span>
          <span className="text-text-secondary">{formatTokens(totalOutput)}</span>
        </div>
      </div>
    </Card>
  )
}

function CronStatus({ jobs, error }: { jobs: CronJob[]; error?: any }) {
  const active = jobs.filter((j) => j.enabled).length
  const errors = jobs.filter((j) => j.status === 'error').length

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 bg-accent-green/20 rounded-lg">
          <Clock className="w-5 h-5 text-accent-green" />
        </div>
        <div>
          <p className="text-2xl font-semibold text-text-primary">{jobs.length}</p>
          <p className="text-xs text-text-tertiary">Cron Jobs</p>
        </div>
      </div>
      {error && (
        <div className="flex items-center gap-2 text-xs text-accent-red mb-2">
          <WifiOff className="w-3 h-3" />
          {error.message}
        </div>
      )}
      <div className="flex gap-4 text-sm">
        <span className="text-text-secondary">{active} active</span>
        {errors > 0 && (
          <span className="text-accent-red">{errors} errors</span>
        )}
      </div>
    </Card>
  )
}

function SessionCount({ sessions, error }: { sessions: Session[]; error?: any }) {
  const active = sessions.filter((s) => s.status === 'active').length

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 bg-accent-yellow/20 rounded-lg">
          <Activity className="w-5 h-5 text-accent-yellow" />
        </div>
        <div>
          <p className="text-2xl font-semibold text-text-primary">{sessions.length}</p>
          <p className="text-xs text-text-tertiary">Total Sessions</p>
        </div>
      </div>
      {error && (
        <div className="flex items-center gap-2 text-xs text-accent-red mb-2">
          <WifiOff className="w-3 h-3" />
          {error.message}
        </div>
      )}
      <div className="text-sm text-text-secondary">
        {active} active now
      </div>
    </Card>
  )
}

// Sort agents: active first, then idle, then offline; within each group by session count descending
function sortAgentsByActiveThenSessions(agents: Agent[]): Agent[] {
  const order: Record<string, number> = { active: 0, idle: 1, offline: 2 }
  return [...agents].sort((a, b) => {
    const statusA = order[a.status ?? 'offline'] ?? 2
    const statusB = order[b.status ?? 'offline'] ?? 2
    if (statusA !== statusB) return statusA - statusB
    return (b.sessionCount ?? 0) - (a.sessionCount ?? 0)
  })
}

function AgentListWidget({ agents, error }: { agents: Agent[]; error?: any }) {
  const sorted = sortAgentsByActiveThenSessions(agents)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agents</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {error ? (
          <div className="flex items-center gap-2 p-4 text-accent-red">
            <WifiOff className="w-4 h-4" />
            {error.message}
          </div>
        ) : (
          <div className="divide-y divide-border max-h-[28rem] overflow-auto">
            {sorted.map((agent) => {
              const name = agent.name ?? 'Unnamed'
              const initial = name.charAt(0).toUpperCase()
              const status = agent.status ?? 'offline'
              const sessionCount = agent.sessionCount ?? 0
              return (
                <div key={agent.id ?? `agent-${name}`} className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-bg-tertiary flex items-center justify-center">
                      <span className="text-xs font-medium text-text-secondary">{initial}</span>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-text-primary">{name}</p>
                      <p className="text-xs text-text-tertiary">{sessionCount} sessions</p>
                    </div>
                  </div>
                  <Badge variant={status === 'active' ? 'success' : status === 'idle' ? 'warning' : 'default'}>
                    {status}
                  </Badge>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// Shared scroll area height so Gateway Logs and Issues cards match
const LOG_LIST_MAX_H = 'max-h-[28rem]'

function LogTailWidget({ logs, error }: { logs: LogEntry[]; error?: any }) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)
  return (
    <Card className="w-full min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Terminal className="w-4 h-4 shrink-0" />
          Gateway Logs
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0 w-full min-w-0">
        {error ? (
          <div className="flex items-center gap-2 p-4 text-accent-red">
            <WifiOff className="w-4 h-4 shrink-0" />
            {error.message}
          </div>
        ) : (
          <div className={`${LOG_LIST_MAX_H} w-full min-w-0 overflow-auto`}>
            {logs.slice(0, 20).map((log, i) => (
              <LogEntryRow
                key={i}
                log={log}
                isExpanded={expandedIndex === i}
                onToggle={() => setExpandedIndex(expandedIndex === i ? null : i)}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function TopIssues({ logs, error }: { logs: LogEntry[]; error?: any }) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)

  if (error) {
    return (
      <Card className="p-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-accent-red/20 rounded-lg">
            <AlertCircle className="w-5 h-5 text-accent-red" />
          </div>
          <div>
            <p className="text-sm font-medium text-accent-red">Error</p>
            <p className="text-xs text-text-tertiary">{error.message}</p>
          </div>
        </div>
      </Card>
    )
  }

  // Treat as issue: log level error, or gateway-style error in message (e.g. errorCode=, errorMessage= at INFO level)
  const isIssue = (l: LogEntry) =>
    (l.level ?? '') === 'error' ||
    /errorCode=|errorMessage=/i.test(l.message ?? '')

  const errors = logs.filter(isIssue)

  if (errors.length === 0) {
    return (
      <Card className="p-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-accent-green/20 rounded-lg">
            <AlertCircle className="w-5 h-5 text-accent-green" />
          </div>
          <div>
            <p className="text-sm font-medium text-text-primary">No Issues</p>
            <p className="text-xs text-text-tertiary">System running smoothly</p>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <Card className="w-full min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-accent-red">
          <AlertCircle className="w-4 h-4 shrink-0" />
          Issues
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0 w-full min-w-0">
        <div className={`${LOG_LIST_MAX_H} w-full min-w-0 overflow-auto`}>
          {errors.map((log, i) => (
            <LogEntryRow
              key={i}
              log={log}
              isExpanded={expandedIndex === i}
              onToggle={() => setExpandedIndex(expandedIndex === i ? null : i)}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

export default function Dashboard() {
  const { isConnected } = useGatewayStatus()

  const { data: agentsData, isLoading: agentsLoading } = useQuery({
    queryKey: ['agents'],
    queryFn: getAgents,
    enabled: isConnected,
    refetchInterval: 60000, // 60s - reduced from 30s
  })

  const { data: sessionsData, isLoading: sessionsLoading } = useQuery({
    queryKey: ['sessions'],
    queryFn: listSessions,
    enabled: isConnected,
    refetchInterval: 60000, // 60s - reduced from 30s
  })

  const { data: cronData, isLoading: cronLoading } = useQuery({
    queryKey: ['cronJobs'],
    queryFn: listCronJobs,
    enabled: isConnected,
    refetchInterval: 120000, // 2min - reduced from 60s
  })

  const { data: logsData, isLoading: logsLoading } = useQuery({
    queryKey: ['logs'],
    queryFn: () => tailLogs(50),
    enabled: isConnected,
    refetchInterval: 15000, // 15s - reduced from 5s
  })

  const agents = agentsData?.agents ?? []
  const agentsError = agentsData?.error
  const sessions = sessionsData?.sessions ?? []
  const sessionsError = sessionsData?.error
  const cronJobs = cronData?.jobs ?? []
  const cronError = cronData?.error
  const logs = logsData?.entries ?? []
  const logsError = logsData?.error

  const enrichedAgents = enrichAgentsWithSessions(agents, sessions)
  const isLoading = agentsLoading || sessionsLoading || cronLoading || logsLoading

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description="CEO command centre — projects, approvals, and system health"
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <AgentOverview agents={enrichedAgents} error={agentsError} />
          <TokenUsage agents={enrichedAgents} />
          <CronStatus jobs={cronJobs} error={cronError} />
          <SessionCount sessions={sessions} error={sessionsError} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {!agentsLoading && <AgentListWidget agents={enrichedAgents} error={agentsError} />}
        {!logsLoading && <LogTailWidget logs={logs} error={logsError} />}
        {!logsLoading && <TopIssues logs={logs} error={logsError} />}
      </div>
    </PageContainer>
  )
}
