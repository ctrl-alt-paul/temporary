import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge, Button, Skeleton } from '@/components/ui'
import { listSessions, abortSession, formatDateTime } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Session } from '@/types'
import { Play, Square, MessageSquare, Clock, Zap, WifiOff } from 'lucide-react'

function formatTokens(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
  return value.toString()
}

// Session display name: label or displayName when set, otherwise "—"
function getSessionName(session: Session): string {
  const name = session.label ?? session.displayName
  return typeof name === 'string' && name.trim() ? name.trim() : '—'
}

function SessionRow({ session, onResume, onAbort }: { session: Session; onResume: () => void; onAbort: () => void }) {
  const status = session.status ?? 'completed'
  const updatedAt = session.updatedAt ?? ''
  return (
    <tr className="border-b border-border hover:bg-bg-tertiary/50 transition-colors">
      <td className="px-4 py-3 text-sm text-text-primary">
        {getSessionName(session)}
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-bg-tertiary rounded-lg">
            <MessageSquare className="w-4 h-4 text-accent-purple" />
          </div>
          <div>
            <p className="text-sm font-medium text-text-primary">{session.agentId ?? '—'}</p>
            <p className="text-xs text-text-tertiary">{session.key ?? ''}</p>
          </div>
        </div>
      </td>
      <td className="px-4 py-3">
        <Badge variant="default">{session.channel ?? '—'}</Badge>
      </td>
      <td className="px-4 py-3">
        <Badge variant={status === 'active' ? 'success' : status === 'idle' ? 'warning' : 'default'}>
          {status}
        </Badge>
      </td>
      <td className="px-4 py-3 text-sm text-text-secondary">{session.messageCount ?? 0}</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1 text-sm text-text-secondary">
          <Zap className="w-3 h-3 text-accent-purple" />
          {formatTokens(session.tokenUsage?.total ?? 0)}
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1 text-xs text-text-tertiary">
          <Clock className="w-3 h-3" />
          {formatDateTime(updatedAt) || '—'}
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onResume}>
            <Play className="w-3 h-3" />
          </Button>
          {status === 'active' && (
            <Button variant="ghost" size="sm" onClick={onAbort}>
              <Square className="w-3 h-3 text-accent-red" />
            </Button>
          )}
        </div>
      </td>
    </tr>
  )
}

function SessionsSkeleton() {
  return (
    <div className="space-y-3">
      {[...Array(5)].map((_, i) => (
        <div key={i} className="flex items-center gap-4 p-4 bg-bg-secondary rounded-lg">
          <Skeleton variant="circular" width={40} height={40} />
          <div className="flex-1 space-y-2">
            <Skeleton variant="text" width="40%" />
            <Skeleton variant="text" width="20%" />
          </div>
          <Skeleton variant="rectangular" width={60} height={24} />
        </div>
      ))}
    </div>
  )
}

export default function Sessions() {
  const { isConnected } = useGatewayStatus()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const { data: sessionsData, isLoading } = useQuery({
    queryKey: ['sessions'],
    queryFn: listSessions,
    enabled: isConnected,
    refetchInterval: 30000, // 30s - reduced from 10s
  })

  const sessions = sessionsData?.sessions ?? []
  const sessionError = sessionsData?.error

  const abortMutation = useMutation({
    mutationFn: ({ sessionKey, runId }: { sessionKey: string; runId?: string }) =>
      abortSession(sessionKey, runId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
    },
  })

  const handleResume = (session: Session) => {
    navigate(`/chat?session=${session.key}&agent=${session.agentId}`)
  }

  const activeSessions = sessions.filter((s) => s.status === 'active')
  const idleSessions = sessions.filter((s) => s.status === 'idle')
  const completedSessions = sessions.filter((s) => s.status === 'completed')

  return (
    <PageContainer>
      <PageHeader
        title="Sessions"
        description="Live sessions via Gateway RPC"
      />

      {isLoading ? (
        <Card>
          <CardContent>
            <SessionsSkeleton />
          </CardContent>
        </Card>
      ) : sessionError ? (
        <Card>
          <CardContent className="py-12 text-center">
            <div className="flex flex-col items-center gap-3">
              <WifiOff className="w-8 h-8 text-accent-red" />
              <p className="text-text-primary font-medium">Connection Error</p>
              <p className="text-text-secondary text-sm">{sessionError.message}</p>
              <Button variant="secondary" size="sm" onClick={() => queryClient.invalidateQueries({ queryKey: ['sessions'] })}>
                Retry
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : sessions.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-text-tertiary">No active sessions</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="p-4">
              <p className="text-2xl font-semibold text-text-primary">{activeSessions.length}</p>
              <p className="text-xs text-text-tertiary">Active</p>
            </Card>
            <Card className="p-4">
              <p className="text-2xl font-semibold text-text-primary">{idleSessions.length}</p>
              <p className="text-xs text-text-tertiary">Idle</p>
            </Card>
            <Card className="p-4">
              <p className="text-2xl font-semibold text-text-primary">{completedSessions.length}</p>
              <p className="text-xs text-text-tertiary">Completed</p>
            </Card>
          </div>

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Name</th>
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Session</th>
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Channel</th>
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Status</th>
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Messages</th>
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Tokens</th>
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Updated</th>
                    <th className="px-4 py-3 text-xs font-medium text-text-tertiary uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((session) => (
                    <SessionRow
                      key={session.key}
                      session={session}
                      onResume={() => handleResume(session)}
                      onAbort={() => abortMutation.mutate({ sessionKey: session.key })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </PageContainer>
  )
}
