import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardHeader, CardContent, CardTitle, Badge, CardSkeleton } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import {
  Users, Clock, Activity, AlertCircle, Terminal, Zap, WifiOff,
  ChevronDown, ChevronRight, Copy, Check,
  Lightbulb, FolderKanban, CheckCircle2, TrendingUp,
  MessageSquare, FileText, ArrowRight,
} from 'lucide-react'
import { getAgents, listSessions, listCronJobs, tailLogs, formatTime, formatDateTime } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { getDashboardStats, getPendingApprovals, getRecentActivity } from '@/services/ProjectService'
import { getPendingGates, approveGate, rejectGate } from '@/services/TaskService'
import { approveBrief } from '@/services/IdeasService'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import type { Agent, Session, CronJob, LogEntry } from '@/types'

// ═══════════════════════════════════════════════════════════════════════
// Shared helpers (used by System tab — preserved from original)
// ═══════════════════════════════════════════════════════════════════════

function sessionAgentId(session: Session): string {
  if (session.agentId) return session.agentId
  if (session.key?.startsWith('agent:')) return session.key.split(':')[1] ?? ''
  return ''
}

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

function formatLogMessage(message: string): string {
  const trimmed = (message ?? '').trim()
  if (!trimmed) return ''
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try { return JSON.stringify(JSON.parse(trimmed), null, 2) } catch { /* not JSON */ }
  }
  return trimmed
}

function extractErrorMessage(msg: string): string {
  const m = msg.match(/errorMessage=(.+?)(?=\s+[a-z]+=|\s*$)/i)
  const s = m?.[1]?.trim()
  return s ? s.replace(/\s+(conn|id)=.*$/i, '').trim() : ''
}

function formatLogSummary(entry: LogEntry): string {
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

const LOG_LEVEL_STYLES: Record<string, string> = {
  error: 'bg-accent-red/20 text-accent-red border-accent-red/40',
  warn: 'bg-accent-yellow/20 text-accent-yellow border-accent-yellow/40',
  info: 'bg-accent-cyan/20 text-accent-cyan border-accent-cyan/40',
  debug: 'bg-bg-tertiary text-text-tertiary border-border',
}

// ═══════════════════════════════════════════════════════════════════════
// Shared components
// ═══════════════════════════════════════════════════════════════════════

function LogEntryRow({ log, isExpanded, onToggle }: { log: LogEntry; isExpanded: boolean; onToggle: () => void }) {
  const [copied, setCopied] = useState(false)
  const level = (log.level ?? 'info') as keyof typeof LOG_LEVEL_STYLES
  const levelStyle = LOG_LEVEL_STYLES[level] ?? LOG_LEVEL_STYLES.info
  const dateTime = formatDateTime(log.timestamp ?? '') || formatTime(log.timestamp) || '—'
  const summary = formatLogSummary(log)
  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    navigator.clipboard.writeText(formatLogMessage(log.raw ?? log.message ?? '')).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="w-full min-w-0 border-b border-border last:border-b-0">
      <div className="flex items-stretch w-full min-w-0">
        <button type="button" onClick={onToggle} className="flex-1 min-w-0 text-left px-4 py-2 hover:bg-bg-tertiary/50 cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:ring-inset">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="shrink-0 text-text-tertiary">{isExpanded ? <ChevronDown className="w-3.5 h-3.5 inline" /> : <ChevronRight className="w-3.5 h-3.5 inline" />}</span>
            <span className="shrink-0 font-medium text-text-primary" title={log.timestamp || undefined}>{dateTime}</span>
            <span className={`shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold border ${levelStyle}`}>{(level ?? 'info').toUpperCase()}</span>
            {log.subsystem && <span className="shrink-0 text-text-tertiary text-xs">{log.subsystem}</span>}
          </div>
          <p className="mt-1 text-text-secondary break-words w-full min-w-0 text-xs">{summary}</p>
        </button>
        <button type="button" onClick={handleCopy} aria-label={copied ? 'Copied' : 'Copy log'} className="shrink-0 flex items-center justify-center px-3 text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary/50 focus:outline-none">
          {copied ? <Check className="w-4 h-4 text-accent-green" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
      {isExpanded && (
        <div className="w-full min-w-0 overflow-auto max-h-64 rounded border border-border bg-bg-tertiary/50 px-4 py-2 mb-2 font-mono text-xs">
          <pre className="whitespace-pre-wrap break-words text-text-secondary min-w-0">{formatLogMessage(log.raw ?? log.message ?? '') || '—'}</pre>
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════
// CEO TAB
// ═══════════════════════════════════════════════════════════════════════

function CEODashboard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const statsQuery = useQuery({ queryKey: ['dashboard-stats'], queryFn: getDashboardStats, refetchInterval: 30000 })
  const approvalsQuery = useQuery({ queryKey: ['dashboard-approvals'], queryFn: getPendingApprovals, refetchInterval: 15000 })
  const activityQuery = useQuery({ queryKey: ['dashboard-activity'], queryFn: getRecentActivity, refetchInterval: 30000 })
  const gatesQuery = useQuery({ queryKey: ['dashboard-gates'], queryFn: getPendingGates, refetchInterval: 15000 })

  const stats = statsQuery.data
  const approvals = approvalsQuery.data ?? []
  const activity = activityQuery.data ?? []
  const pendingGates = gatesQuery.data ?? []

  const handleApproveBrief = async (briefId: string) => {
    try {
      const { projectId } = await approveBrief(briefId)
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-approvals'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-activity'] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      if (projectId) navigate(`/projects/${projectId}`)
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const handleApproveGate = async (projectId: string) => {
    try {
      await approveGate(projectId, '')
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-gates'] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      navigate(`/projects/${projectId}`)
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const handleRejectGate = async (projectId: string) => {
    const reason = prompt('Rejection reason (required):')
    if (!reason || reason.trim().length < 5) {
      alert('Rejection requires feedback (min 5 characters)')
      return
    }
    try {
      await rejectGate(projectId, reason)
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-gates'] })
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const isLoading = statsQuery.isLoading

  return (
    <div className="space-y-6">
      {/* Stat cards */}
      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
        </div>
      ) : stats ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-4 cursor-pointer hover:border-accent-cyan/40 transition-colors" onClick={() => navigate('/projects')}>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-accent-cyan/20 rounded-lg"><FolderKanban className="w-5 h-5 text-accent-cyan" /></div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{stats.activeProjects}</p>
                <p className="text-xs text-text-tertiary">Active Projects</p>
              </div>
            </div>
            {stats.totalProjects > stats.activeProjects && (
              <p className="text-xs text-text-tertiary">{stats.totalProjects} total</p>
            )}
          </Card>

          <Card className="p-4 cursor-pointer hover:border-accent-red/40 transition-colors" onClick={() => document.getElementById('approvals-section')?.scrollIntoView({ behavior: 'smooth' })}>
            <div className="flex items-center gap-3 mb-2">
              <div className={`p-2 rounded-lg ${stats.pendingApprovals > 0 ? 'bg-accent-red/20' : 'bg-accent-green/20'}`}>
                <CheckCircle2 className={`w-5 h-5 ${stats.pendingApprovals > 0 ? 'text-accent-red' : 'text-accent-green'}`} />
              </div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{stats.pendingApprovals}</p>
                <p className="text-xs text-text-tertiary">Pending Approvals</p>
              </div>
            </div>
            {stats.pendingApprovals > 0 && (
              <p className="text-xs text-accent-red font-medium">Needs your attention</p>
            )}
          </Card>

          <Card className="p-4 cursor-pointer hover:border-accent-yellow/40 transition-colors" onClick={() => navigate('/ideas')}>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-accent-yellow/20 rounded-lg"><Lightbulb className="w-5 h-5 text-accent-yellow" /></div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{stats.exploringIdeas}</p>
                <p className="text-xs text-text-tertiary">Ideas Exploring</p>
              </div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-accent-purple/20 rounded-lg"><TrendingUp className="w-5 h-5 text-accent-purple" /></div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{formatTokens(stats.tokenSpent)}</p>
                <p className="text-xs text-text-tertiary">Tokens Spent</p>
              </div>
            </div>
            {stats.tokenBudget > 0 && (
              <div className="mt-2">
                <div className="flex justify-between text-xs text-text-tertiary mb-1">
                  <span>Budget</span>
                  <span>{formatTokens(stats.tokenBudget)}</span>
                </div>
                <div className="h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
                  <div
                    className="h-full bg-accent-purple rounded-full transition-all"
                    style={{ width: `${Math.min(100, (stats.tokenSpent / stats.tokenBudget) * 100)}%` }}
                  />
                </div>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Pending approvals */}
      <div id="approvals-section">
        {approvals.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-accent-red">
                <AlertCircle className="w-4 h-4" />
                Pending Approvals ({approvals.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border">
              {approvals.map(approval => (
                <div key={approval.id} className="px-4 py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <FileText className="w-4 h-4 text-accent-cyan shrink-0" />
                        <span className="font-medium text-text-primary text-sm">{approval.ideaName}</span>
                        <Badge variant="purple" className="text-[10px]">Brief v{approval.version}</Badge>
                      </div>
                      {approval.content.description && (
                        <p className="text-xs text-text-secondary mt-1 line-clamp-2">{approval.content.description}</p>
                      )}
                      <div className="flex flex-wrap gap-3 mt-2 text-[10px] text-text-tertiary">
                        <span>{approval.content.features?.must?.length ?? 0} must-have features</span>
                        <span>{approval.content.completionPct}% canvas complete</span>
                        <span>Generated {new Date(approval.createdAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => navigate(`/ideas`)}>
                        Review
                      </Button>
                      <Button variant="primary" size="sm" onClick={() => handleApproveBrief(approval.id)}>
                        Approve
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : pendingGates.length === 0 ? (
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-accent-green/20 rounded-lg">
                <CheckCircle2 className="w-5 h-5 text-accent-green" />
              </div>
              <div>
                <p className="text-sm font-medium text-text-primary">No Pending Approvals</p>
                <p className="text-xs text-text-tertiary">All clear — nothing waiting on you</p>
              </div>
            </div>
          </Card>
        ) : null}

        {/* Pending gate advances */}
        {pendingGates.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-accent-yellow">
                <Activity className="w-4 h-4" />
                Stage Advance Requests ({pendingGates.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border">
              {pendingGates.map((gate: any) => (
                <div key={gate.id} className="px-4 py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-text-primary text-sm">{gate.projectName}</p>
                      <p className="text-xs text-text-secondary mt-1">{gate.message}</p>
                      <div className="flex flex-wrap gap-3 mt-2 text-[10px] text-text-tertiary">
                        {gate.gateName && <span>Gate: {gate.gateName}</span>}
                        <span>Requested {new Date(gate.createdAt).toLocaleDateString()}</span>
                        {gate.override && <span className="text-accent-yellow">⚠ Override requested</span>}
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => handleRejectGate(gate.projectId)}>
                        Reject
                      </Button>
                      <Button variant="primary" size="sm" onClick={() => handleApproveGate(gate.projectId)}>
                        Approve
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Activity feed */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="w-4 h-4" />
            Recent Activity
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {activityQuery.isLoading ? (
            <div className="p-4 text-sm text-text-tertiary">Loading…</div>
          ) : activity.length === 0 ? (
            <div className="p-4 text-sm text-text-tertiary">No activity yet. Start an idea in the Ideas Lab!</div>
          ) : (
            <div className="divide-y divide-border max-h-[28rem] overflow-auto">
              {activity.map(item => (
                <div key={item.id} className="px-4 py-3 flex items-start gap-3 hover:bg-bg-tertiary/30 transition-colors">
                  <div className="mt-0.5 shrink-0">
                    {item.type === 'idea_message' ? (
                      <MessageSquare className={`w-4 h-4 ${item.role === 'assistant' ? 'text-accent-cyan' : 'text-text-tertiary'}`} />
                    ) : item.type === 'brief' ? (
                      <FileText className="w-4 h-4 text-accent-purple" />
                    ) : (
                      <FolderKanban className="w-4 h-4 text-accent-green" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-text-primary">
                        {item.type === 'idea_message' ? (item.role === 'user' ? 'CEO' : 'Dex') : 'System'}
                      </span>
                      {item.ideaName && (
                        <>
                          <ArrowRight className="w-3 h-3 text-text-tertiary" />
                          <span className="text-accent-cyan">{item.ideaName}</span>
                        </>
                      )}
                      <span className="text-text-tertiary ml-auto shrink-0">
                        {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">{item.content}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════
// SYSTEM TAB (preserved from original dashboard)
// ═══════════════════════════════════════════════════════════════════════

function SystemDashboard() {
  const { isConnected } = useGatewayStatus()

  const { data: agentsData, isLoading: agentsLoading } = useQuery({ queryKey: ['agents'], queryFn: getAgents, enabled: isConnected, refetchInterval: 60000 })
  const { data: sessionsData, isLoading: sessionsLoading } = useQuery({ queryKey: ['sessions'], queryFn: listSessions, enabled: isConnected, refetchInterval: 60000 })
  const { data: cronData, isLoading: cronLoading } = useQuery({ queryKey: ['cronJobs'], queryFn: listCronJobs, enabled: isConnected, refetchInterval: 120000 })
  const { data: logsData, isLoading: logsLoading } = useQuery({ queryKey: ['logs'], queryFn: () => tailLogs(50), enabled: isConnected, refetchInterval: 15000 })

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

  // Stat cards
  const StatCard = ({ icon: Icon, iconBg, value, label, error: err, children }: {
    icon: any; iconBg: string; value: number | string; label: string; error?: any; children?: React.ReactNode
  }) => (
    <Card className="p-4">
      <div className="flex items-center gap-3 mb-2">
        <div className={`p-2 ${iconBg} rounded-lg`}><Icon className="w-5 h-5" /></div>
        <div>
          <p className="text-2xl font-semibold text-text-primary">{value}</p>
          <p className="text-xs text-text-tertiary">{label}</p>
        </div>
      </div>
      {err && <div className="flex items-center gap-2 text-xs text-accent-red mb-2"><WifiOff className="w-3 h-3" />{err.message}</div>}
      {children}
    </Card>
  )

  const active = agents.filter(a => a.status === 'active').length
  const idle = agents.filter(a => a.status === 'idle').length
  const offline = agents.filter(a => a.status === 'offline').length
  const totalInput = enrichedAgents.reduce((s, a) => s + (a.tokenUsage?.input ?? 0), 0)
  const totalOutput = enrichedAgents.reduce((s, a) => s + (a.tokenUsage?.output ?? 0), 0)
  const totalTokens = totalInput + totalOutput
  const cronActive = cronJobs.filter(j => j.enabled).length
  const cronErrors = cronJobs.filter(j => j.status === 'error').length
  const sessionsActive = sessions.filter(s => s.status === 'active').length

  // Sort agents for list
  const sortedAgents = [...enrichedAgents].sort((a, b) => {
    const order: Record<string, number> = { active: 0, idle: 1, offline: 2 }
    const d = (order[a.status ?? 'offline'] ?? 2) - (order[b.status ?? 'offline'] ?? 2)
    return d !== 0 ? d : (b.sessionCount ?? 0) - (a.sessionCount ?? 0)
  })

  // Issues
  const isIssue = (l: LogEntry) => (l.level ?? '') === 'error' || /errorCode=|errorMessage=/i.test(l.message ?? '')
  const errors = logs.filter(isIssue)
  const [expandedLog, setExpandedLog] = useState<number | null>(null)
  const [expandedIssue, setExpandedIssue] = useState<number | null>(null)

  return (
    <div className="space-y-6">
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard icon={Users} iconBg="bg-accent-cyan/20 text-accent-cyan" value={agents.length} label="Total Agents" error={agentsError}>
            <div className="flex gap-4 text-sm">
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-accent-green" /><span className="text-text-secondary">{active} active</span></span>
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-accent-yellow" /><span className="text-text-secondary">{idle} idle</span></span>
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-text-tertiary" /><span className="text-text-secondary">{offline} offline</span></span>
            </div>
          </StatCard>
          <StatCard icon={Zap} iconBg="bg-accent-purple/20 text-accent-purple" value={formatTokens(totalTokens)} label="Total Tokens">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-text-tertiary">Input</span><span className="text-text-secondary">{formatTokens(totalInput)}</span></div>
              <div className="flex justify-between"><span className="text-text-tertiary">Output</span><span className="text-text-secondary">{formatTokens(totalOutput)}</span></div>
            </div>
          </StatCard>
          <StatCard icon={Clock} iconBg="bg-accent-green/20 text-accent-green" value={cronJobs.length} label="Cron Jobs" error={cronError}>
            <div className="flex gap-4 text-sm">
              <span className="text-text-secondary">{cronActive} active</span>
              {cronErrors > 0 && <span className="text-accent-red">{cronErrors} errors</span>}
            </div>
          </StatCard>
          <StatCard icon={Activity} iconBg="bg-accent-yellow/20 text-accent-yellow" value={sessions.length} label="Total Sessions" error={sessionsError}>
            <div className="text-sm text-text-secondary">{sessionsActive} active now</div>
          </StatCard>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Agents list */}
        {!agentsLoading && (
          <Card>
            <CardHeader><CardTitle>Agents</CardTitle></CardHeader>
            <CardContent className="p-0">
              {agentsError ? (
                <div className="flex items-center gap-2 p-4 text-accent-red"><WifiOff className="w-4 h-4" />{agentsError.message}</div>
              ) : (
                <div className="divide-y divide-border max-h-[28rem] overflow-auto">
                  {sortedAgents.map(agent => {
                    const name = agent.name ?? 'Unnamed'
                    return (
                      <div key={agent.id ?? name} className="flex items-center justify-between px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-bg-tertiary flex items-center justify-center">
                            <span className="text-xs font-medium text-text-secondary">{name.charAt(0).toUpperCase()}</span>
                          </div>
                          <div>
                            <p className="text-sm font-medium text-text-primary">{name}</p>
                            <p className="text-xs text-text-tertiary">{agent.sessionCount ?? 0} sessions</p>
                          </div>
                        </div>
                        <Badge variant={agent.status === 'active' ? 'success' : agent.status === 'idle' ? 'warning' : 'default'}>{agent.status ?? 'offline'}</Badge>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Gateway logs */}
        {!logsLoading && (
          <Card className="w-full min-w-0">
            <CardHeader><CardTitle className="flex items-center gap-2"><Terminal className="w-4 h-4" /> Gateway Logs</CardTitle></CardHeader>
            <CardContent className="p-0 w-full min-w-0">
              {logsError ? (
                <div className="flex items-center gap-2 p-4 text-accent-red"><WifiOff className="w-4 h-4" />{logsError.message}</div>
              ) : (
                <div className="max-h-[28rem] w-full min-w-0 overflow-auto">
                  {logs.slice(0, 20).map((log, i) => (
                    <LogEntryRow key={i} log={log} isExpanded={expandedLog === i} onToggle={() => setExpandedLog(expandedLog === i ? null : i)} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Issues */}
        {!logsLoading && (
          errors.length > 0 ? (
            <Card className="w-full min-w-0">
              <CardHeader><CardTitle className="flex items-center gap-2 text-accent-red"><AlertCircle className="w-4 h-4" /> Issues</CardTitle></CardHeader>
              <CardContent className="p-0 w-full min-w-0">
                <div className="max-h-[28rem] w-full min-w-0 overflow-auto">
                  {errors.map((log, i) => (
                    <LogEntryRow key={i} log={log} isExpanded={expandedIssue === i} onToggle={() => setExpandedIssue(expandedIssue === i ? null : i)} />
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-accent-green/20 rounded-lg"><AlertCircle className="w-5 h-5 text-accent-green" /></div>
                <div>
                  <p className="text-sm font-medium text-text-primary">No Issues</p>
                  <p className="text-xs text-text-tertiary">System running smoothly</p>
                </div>
              </div>
            </Card>
          )
        )}
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════
// MAIN DASHBOARD — TAB CONTAINER
// ═══════════════════════════════════════════════════════════════════════

export default function Dashboard() {
  const [tab, setTab] = useState<'ceo' | 'system'>('ceo')

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description={tab === 'ceo' ? 'CEO command centre' : 'Gateway health, agents, and system logs'}
      />

      {/* Tab bar */}
      <div className="flex gap-1 mb-6 bg-bg-tertiary rounded-lg p-1 w-fit">
        <button
          onClick={() => setTab('ceo')}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            tab === 'ceo'
              ? 'bg-bg-secondary text-accent-cyan shadow-sm'
              : 'text-text-tertiary hover:text-text-primary'
          }`}
        >
          CEO
        </button>
        <button
          onClick={() => setTab('system')}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            tab === 'system'
              ? 'bg-bg-secondary text-accent-cyan shadow-sm'
              : 'text-text-tertiary hover:text-text-primary'
          }`}
        >
          System
        </button>
      </div>

      {tab === 'ceo' ? <CEODashboard /> : <SystemDashboard />}
    </PageContainer>
  )
}
