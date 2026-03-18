import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardHeader, CardContent, CardTitle, Badge, CardSkeleton } from '@/components/ui'
import { Users, Clock, Activity, AlertCircle, Terminal, Zap, WifiOff } from 'lucide-react'
import { getAgents, listSessions, listCronJobs, tailLogs } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Agent, Session, CronJob, LogEntry } from '@/types'

function formatTokens(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
  return value.toString()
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

function AgentListWidget({ agents, error }: { agents: Agent[]; error?: any }) {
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
          <div className="divide-y divide-border">
            {agents.slice(0, 5).map((agent) => {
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

function LogTailWidget({ logs, error }: { logs: LogEntry[]; error?: any }) {
  const levelColors = {
    debug: 'text-text-tertiary',
    info: 'text-accent-cyan',
    warn: 'text-accent-yellow',
    error: 'text-accent-red',
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Terminal className="w-4 h-4" />
          Gateway Logs
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {error ? (
          <div className="flex items-center gap-2 p-4 text-accent-red">
            <WifiOff className="w-4 h-4" />
            {error.message}
          </div>
        ) : (
          <div className="h-48 overflow-auto font-mono text-xs">
            {logs.slice(0, 20).map((log, i) => {
              const ts = log.timestamp ?? ''
              const level = log.level ?? 'info'
              const message = log.message ?? ''
              return (
                <div key={i} className="px-4 py-1.5 hover:bg-bg-tertiary/50">
                  <span className="text-text-tertiary">
                    {ts ? new Date(ts).toLocaleTimeString() : '--'}
                  </span>
                  <span className={`mx-2 ${levelColors[level] ?? levelColors.info}`}>
                    [{level.toUpperCase()}]
                  </span>
                  <span className="text-text-secondary">{message}</span>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function TopIssues({ logs, error }: { logs: LogEntry[]; error?: any }) {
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

  const errors = logs.filter((l) => (l.level ?? '') === 'error').slice(0, 5)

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
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-accent-red">
          <AlertCircle className="w-4 h-4" />
          Top Issues
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y divide-border">
          {errors.map((log, i) => (
            <div key={i} className="px-4 py-3">
              <p className="text-sm text-text-primary">{log.message ?? ''}</p>
              <p className="text-xs text-text-tertiary mt-1">
                {log.subsystem ?? ''} • {log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : '--'}
              </p>
            </div>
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

  const isLoading = agentsLoading || sessionsLoading || cronLoading || logsLoading

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description="Overview of your OpenClaw agents and system"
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
          <AgentOverview agents={agents} error={agentsError} />
          <TokenUsage agents={agents} />
          <CronStatus jobs={cronJobs} error={cronError} />
          <SessionCount sessions={sessions} error={sessionsError} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {!agentsLoading && <AgentListWidget agents={agents} error={agentsError} />}
        {!logsLoading && <LogTailWidget logs={logs} error={logsError} />}
        {!logsLoading && <TopIssues logs={logs} error={logsError} />}
      </div>
    </PageContainer>
  )
}
