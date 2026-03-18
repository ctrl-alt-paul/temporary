import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge, Skeleton, Button } from '@/components/ui'
import { tailLogs } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { LogEntry } from '@/types'
import { AlertCircle, Info, AlertTriangle, Bug, WifiOff } from 'lucide-react'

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
          <span>{entry.timestamp ? new Date(entry.timestamp).toLocaleString() : '--'}</span>
        </div>
      </div>
    </div>
  )
}

function ActivitySkeleton() {
  return (
    <div className="space-y-4">
      {[...Array(10)].map((_, i) => (
        <div key={i} className="flex gap-3">
          <Skeleton variant="circular" width={36} height={36} />
          <div className="flex-1 space-y-2">
            <Skeleton variant="text" width="80%" />
            <Skeleton variant="text" width="40%" />
          </div>
        </div>
      ))}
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
    const date = ts ? new Date(ts).toLocaleDateString() : 'Unknown'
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
              <ActivitySkeleton />
            </CardContent>
          </Card>
        ) : logsError ? (
          <Card>
            <CardContent className="py-12 text-center">
              <div className="flex flex-col items-center gap-3">
                <WifiOff className="w-8 h-8 text-accent-red" />
                <p className="text-text-primary font-medium">Connection Error</p>
                <p className="text-text-secondary text-sm">{logsError.message}</p>
                <Button variant="secondary" size="sm" onClick={() => refetch()}>
                  Retry
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : Object.keys(groupedLogs).length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-text-tertiary">No activity yet</p>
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
