import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge, Button, StatusBadge, ErrorCard, EmptyState, ListSkeleton } from '@/components/ui'
import { listSessions, abortSession, formatDateTime } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Session } from '@/types'
import { Play, Square, MessageSquare, Clock, Zap } from 'lucide-react'
import { formatTokens } from '@/lib/format'

function getSessionName(session: Session): string {
  const name = session.label ?? session.displayName
  return typeof name === 'string' && name.trim() ? name.trim() : '—'
}

function SessionRow({ session, onResume, onAbort }: { session: Session; onResume: () => void; onAbort: () => void }) {
  const status = session.status ?? 'completed'
  const updatedAt = session.updatedAt ?? ''
  return (
    <tr className="border-b border-border hover:bg-bg-tertiary/50 transition-colors">
      <td className="px-4 py-3 text-sm text-text-primary">{getSessionName(session)}</td>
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
      <td className="px-4 py-3"><Badge variant="default">{session.channel ?? '—'}</Badge></td>
      <td className="px-4 py-3"><StatusBadge status={status} type="session" /></td>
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

function MobileSessionCard({ session, onResume, onAbort }: { session: Session; onResume: () => void; onAbort: () => void }) {
  const status = session.status ?? 'completed'
  const updatedAt = session.updatedAt ?? ''
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-primary truncate">{getSessionName(session)}</p>
          <p className="text-xs text-text-tertiary truncate">{session.key ?? '—'}</p>
        </div>
        <StatusBadge status={status} type="session" />
      </div>
      <div className="flex items-center gap-3">
        <div className="p-2 bg-bg-tertiary rounded-lg">
          <MessageSquare className="w-4 h-4 text-accent-purple" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-primary truncate">{session.agentId ?? '—'}</p>
          <p className="text-xs text-text-tertiary">{session.channel ?? '—'}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div><p className="text-text-tertiary">Messages</p><p className="text-text-secondary">{session.messageCount ?? 0}</p></div>
        <div><p className="text-text-tertiary">Tokens</p><p className="text-text-secondary">{formatTokens(session.tokenUsage?.total ?? 0)}</p></div>
        <div className="col-span-2 flex items-center gap-1 text-text-tertiary">
          <Clock className="w-3 h-3" />
          {formatDateTime(updatedAt) || '—'}
        </div>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <Button variant="secondary" size="sm" onClick={onResume} className="w-full sm:w-auto">
          <Play className="w-3 h-3" /> Resume
        </Button>
        {status === 'active' && (
          <Button variant="ghost" size="sm" onClick={onAbort} className="w-full sm:w-auto text-accent-red">
            <Square className="w-3 h-3" /> Abort
          </Button>
        )}
      </div>
    </Card>
  )
}

export default function Sessions() {
  const { isConnected } = useGatewayStatus()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const { data: sessionsData, isLoading } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => listSessions(),
    enabled: isConnected,
    refetchInterval: 30000,
  })

  const sessions = sessionsData?.sessions ?? []
  const sessionError = sessionsData?.error

  const abortMutation = useMutation({
    mutationFn: ({ sessionKey, runId }: { sessionKey: string; runId?: string }) => abortSession(sessionKey, runId),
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
      <PageHeader title="Sessions" description="Live sessions via Gateway RPC" />

      {isLoading ? (
        <Card>
          <CardContent>
            <ListSkeleton rows={5} showAvatar />
          </CardContent>
        </Card>
      ) : sessionError ? (
        <ErrorCard error={sessionError} onRetry={() => queryClient.invalidateQueries({ queryKey: ['sessions'] })} />
      ) : sessions.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState message="No active sessions" />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="p-4"><p className="text-2xl font-semibold text-text-primary">{activeSessions.length}</p><p className="text-xs text-text-tertiary">Active</p></Card>
            <Card className="p-4"><p className="text-2xl font-semibold text-text-primary">{idleSessions.length}</p><p className="text-xs text-text-tertiary">Idle</p></Card>
            <Card className="p-4"><p className="text-2xl font-semibold text-text-primary">{completedSessions.length}</p><p className="text-xs text-text-tertiary">Completed</p></Card>
          </div>

          <div className="space-y-3 md:hidden">
            {sessions.map((session) => (
              <MobileSessionCard
                key={session.key}
                session={session}
                onResume={() => handleResume(session)}
                onAbort={() => abortMutation.mutate({ sessionKey: session.key })}
              />
            ))}
          </div>

          <Card className="hidden md:block">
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
