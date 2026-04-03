/**
 * SystemDashboard — gateway health, agents, sessions, cron, and system logs.
 * @module components/dashboard/SystemDashboard
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Users, Clock, Activity, AlertCircle, Terminal, Zap, WifiOff,
} from 'lucide-react'
import { Card, CardHeader, CardContent, CardTitle, CardSkeleton, StatusBadge } from '@/components/ui'
import { getAgents, listSessions, listCronJobs, tailLogs } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { formatTokens } from '@/lib/format'
import { enrichAgentsWithSessions, formatLogSummary } from '@/utils/dashboardUtils'
import { StatCard } from './StatCard'
import { LogEntryRow } from './LogEntryRow'
import type { LogEntry } from '@/types'

/**
 * Self-contained system dashboard with agent stats, enriched agent list,
 * cron jobs summary, gateway logs, and issues panel.
 */
export function SystemDashboard() {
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

  const active = agents.filter(a => a.status === 'active').length
  const idle = agents.filter(a => a.status === 'idle').length
  const offline = agents.filter(a => a.status === 'offline').length
  const totalInput = enrichedAgents.reduce((s, a) => s + (a.tokenUsage?.input ?? 0), 0)
  const totalOutput = enrichedAgents.reduce((s, a) => s + (a.tokenUsage?.output ?? 0), 0)
  const totalTokens = totalInput + totalOutput
  const cronActive = cronJobs.filter(j => j.enabled).length
  const cronErrors = cronJobs.filter(j => j.status === 'error').length
  const sessionsActive = sessions.filter(s => s.status === 'active').length

  const sortedAgents = [...enrichedAgents].sort((a, b) => {
    const order: Record<string, number> = { active: 0, idle: 1, offline: 2 }
    const d = (order[a.status ?? 'offline'] ?? 2) - (order[b.status ?? 'offline'] ?? 2)
    return d !== 0 ? d : (b.sessionCount ?? 0) - (a.sessionCount ?? 0)
  })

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
                        <StatusBadge status={agent.status ?? 'offline'} type="session" />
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
