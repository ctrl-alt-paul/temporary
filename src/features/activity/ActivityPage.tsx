import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge, Button, ErrorCard, EmptyState, ListSkeleton } from '@/components/ui'
import { tailLogs, formatDate, formatDateTime } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { LogEntry } from '@/types'
import { AlertCircle, Info, AlertTriangle, Bug } from 'lucide-react'

const levelConfig = {
  debug: { icon: Bug, color: 'text-text-tertiary', badge: 'default' as const },
  info: { icon: Info, color: 'text-accent-cyan', badge: 'info' as const },
  warn: { icon: AlertTriangle, color: 'text-accent-yellow', badge: 'warning' as const },
  error: { icon: AlertCircle, color: 'text-accent-red', badge: 'error' as const },
}

function ActivityItem({ entry }: { entry: LogEntry }) {
  const level = entry.level ?? 'info'
  const config = levelConfig[level] ?? levelConfig.info
  const Icon = config?.icon ?? levelConfig.info.icon

  return (
    <div className="flex gap-3 py-3 border-b border-border last:border-0">
      <div className={`p-2 rounded-lg bg-bg-tertiary ${config?.color ?? ''}`}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm text-text-primary">{entry.message ?? ''}</p>
          <Badge variant={config?.badge ?? 'default'}>{level}</Badge>
        </div>
        <div className="flex items-center gap-2 mt-1 text-xs text-text-tertiary">
          <span>{entry.subsystem ?? ''}</span>
          <span>•</span>
          <span>{formatDateTime(entry.timestamp) || '--'}</span>
        </div>
      </div>
    </div>
  )
}


export default function Activity() {
  const { isConnected } = useGatewayStatus()
  const { data: logsData, isLoading, refetch } = useQuery({
    queryKey: ['activity'],
    queryFn: () => tailLogs(100),
    enabled: isConnected,
    refetchInterval: 15000, // 15s - reduced from 5s
  })

  const logs = logsData?.entries ?? []
  const logsError = logsData?.error

  const groupedLogs = logs.reduce((acc, log) => {
    const ts = log.timestamp
    const date = ts ? formatDate(ts) : 'Unknown'
    if (!acc[date]) acc[date] = []
    acc[date].push(log)
    return acc
  }, {} as Record<string, LogEntry[]>)

  return (
    <PageContainer>
      <PageHeader
        title="Activity"
        description="Recent events across agents, cron jobs, and system"
      />

      <div className="grid gap-6">
        {isLoading ? (
          <Card>
            <CardContent>
              <ListSkeleton rows={10} showAvatar />
            </CardContent>
          </Card>
        ) : logsError ? (
          <ErrorCard error={logsError} onRetry={() => refetch()} />
        ) : Object.keys(groupedLogs).length === 0 ? (
          <Card>
            <CardContent>
              <EmptyState message="No activity yet" />
            </CardContent>
          </Card>
        ) : (
          Object.entries(groupedLogs).map(([date, entries]) => (
            <div key={date}>
              <h2 className="text-sm font-medium text-text-secondary mb-3">{date}</h2>
              <Card>
                <CardContent className="p-4">
                  {entries.map((entry, i) => (
                    <ActivityItem key={`${date}-${i}`} entry={entry} />
                  ))}
                </CardContent>
              </Card>
            </div>
          ))
        )}
      </div>
    </PageContainer>
  )
}
