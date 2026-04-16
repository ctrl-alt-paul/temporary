/**
 * NotificationCenterPage — full /notifications page with filters, pagination,
 * severity-based rendering, inline actions, and bulk operations.
 * Linked from bell dropdown "View all →" and from sidebar.
 *
 * Spec: docs/dex/09f-notification-page.md
 */
import { useState, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Bell, AlertTriangle, AlertCircle, Info, CheckCheck, Archive, Pin, Search } from 'lucide-react'
import { PageContainer, PageHeader } from '@/components/layout'
import { EmptyState } from '@/components/ui/EmptyState'
import { cn } from '@/lib/utils'
import * as notifService from '@/services/notificationService'
import type { NotificationV2, NotificationAction } from '@/types/notification'

const SEVERITY_CONFIG = {
  info:     { Icon: Info,          colour: 'text-accent-cyan',  bg: 'bg-accent-cyan/[0.03]' },
  warn:     { Icon: AlertTriangle, colour: 'text-accent-amber', bg: 'bg-accent-amber/[0.03]' },
  error:    { Icon: AlertCircle,   colour: 'text-accent-red',   bg: 'bg-accent-red/[0.03]' },
  critical: { Icon: AlertCircle,   colour: 'text-accent-red',   bg: 'bg-accent-red/[0.06]' },
} as const

const SEVERITIES = ['info', 'warn', 'error', 'critical'] as const

function formatTime(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const diffMin = Math.floor((now.getTime() - d.getTime()) / 60_000)
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function parseActions(json: string | null): NotificationAction[] {
  if (!json) return []
  try { return JSON.parse(json) } catch { return [] }
}

export default function NotificationCenterPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [severityFilter, setSeverityFilter] = useState<string | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const { data, isLoading } = useQuery({
    queryKey: ['notif-center', severityFilter, unreadOnly, searchTerm],
    queryFn: () => notifService.listNotifications({
      severity: severityFilter || undefined,
      unread: unreadOnly || undefined,
      search: searchTerm || undefined,
      limit: 100,
    }),
    refetchInterval: 30_000,
  })

  const notifications = useMemo(() => data?.notifications ?? [], [data])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['notif-center'] })
    queryClient.invalidateQueries({ queryKey: ['notif-v2-count'] })
    queryClient.invalidateQueries({ queryKey: ['notif-v2-list'] })
  }

  const handleMarkAllRead = async () => {
    await notifService.markAllRead()
    invalidate()
  }

  const handleBulkArchive = async () => {
    if (selected.size === 0) return
    await notifService.bulkArchive([...selected])
    setSelected(new Set())
    invalidate()
  }

  const handleBulkPin = async () => {
    if (selected.size === 0) return
    await notifService.bulkPin([...selected], true)
    setSelected(new Set())
    invalidate()
  }

  const handleRowClick = async (n: NotificationV2) => {
    await notifService.markRead(n.id)
    invalidate()
    if (n.deep_link) navigate(n.deep_link)
  }

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <PageContainer>
      <PageHeader title="Notifications" />

      {/* Top bar — search + filters + bulk actions */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
          <input
            type="text"
            placeholder="Search notifications..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={cn(
              'w-full pl-8 pr-3 py-1.5 rounded-md text-xs',
              'bg-bg-tertiary border border-border text-text-primary',
              'placeholder:text-text-tertiary focus:outline-none focus:border-accent-cyan/50',
            )}
          />
        </div>

        {/* Severity chips */}
        <div className="flex gap-1">
          {SEVERITIES.map(s => (
            <button
              key={s}
              onClick={() => setSeverityFilter(severityFilter === s ? null : s)}
              className={cn(
                'px-2 py-1 rounded-sm text-[10px] font-medium transition-colors border',
                severityFilter === s
                  ? `${SEVERITY_CONFIG[s].colour} border-current bg-current/10`
                  : 'text-text-tertiary border-border hover:border-border-hover',
              )}
            >
              {s}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 text-[10px] text-text-tertiary cursor-pointer">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} className="rounded" />
          Unread only
        </label>

        {/* Bulk actions */}
        <div className="flex gap-1 ml-auto">
          <button onClick={handleMarkAllRead} className="p-1.5 rounded text-text-tertiary hover:text-accent-cyan transition-colors" title="Mark all read">
            <CheckCheck size={14} />
          </button>
          {selected.size > 0 && (
            <>
              <button onClick={handleBulkArchive} className="p-1.5 rounded text-text-tertiary hover:text-accent-amber transition-colors" title={`Archive ${selected.size} selected`}>
                <Archive size={14} />
              </button>
              <button onClick={handleBulkPin} className="p-1.5 rounded text-text-tertiary hover:text-accent-cyan transition-colors" title={`Pin ${selected.size} selected`}>
                <Pin size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="text-center py-10 text-text-tertiary text-xs">Loading...</div>
      ) : notifications.length === 0 ? (
        <EmptyState icon={Bell} message={unreadOnly ? 'No unread notifications' : 'No notifications yet'} />
      ) : (
        <div className="flex flex-col border border-border rounded-lg overflow-hidden">
          {notifications.map((n) => {
            const severity = (n.severity || 'info') as keyof typeof SEVERITY_CONFIG
            const config = SEVERITY_CONFIG[severity] || SEVERITY_CONFIG.info
            const { Icon } = config
            const isUnread = !n.read_at
            const actions = parseActions(n.actions_json)
            const isSelected = selected.has(n.id)

            return (
              <div
                key={n.id}
                className={cn(
                  'flex items-start gap-3 px-4 py-3 cursor-pointer transition-colors',
                  'border-b border-border-subtle last:border-b-0',
                  'hover:bg-bg-hover',
                  isUnread && config.bg,
                  isSelected && 'ring-1 ring-accent-cyan/30',
                )}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleSelect(n.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="mt-1 rounded"
                />
                <div onClick={() => handleRowClick(n)} className="flex items-start gap-2.5 flex-1 min-w-0">
                  <Icon className={cn('w-4 h-4 flex-shrink-0 mt-0.5', config.colour)} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className={cn('text-xs truncate', isUnread ? 'text-text-primary font-medium' : 'text-text-secondary')}>
                        {n.title}
                      </p>
                      {isUnread && <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', severity === 'critical' ? 'bg-accent-red' : 'bg-accent-cyan')} />}
                      {n.pinned === 1 && <Pin size={10} className="text-accent-cyan flex-shrink-0" />}
                    </div>
                    {n.body && <p className="text-[11px] text-text-tertiary mt-0.5 line-clamp-2">{n.body}</p>}
                    <p className="text-[10px] text-text-tertiary mt-0.5">{formatTime(n.created_at)}</p>
                    {actions.length > 0 && isUnread && (
                      <div className="flex gap-1.5 mt-1.5">
                        {actions.filter(a => a.key !== 'view').slice(0, 3).map(action => (
                          <button
                            key={action.key}
                            onClick={(e) => {
                              e.stopPropagation()
                              notifService.executeAction(n.id, action.key, action.payload as Record<string, unknown>).then(() => invalidate())
                            }}
                            className={cn(
                              'text-[10px] px-2 py-0.5 rounded-sm transition-colors',
                              'bg-bg-tertiary text-text-secondary hover:text-text-primary hover:bg-bg-hover',
                              action.key === 'approve' && 'hover:text-accent-green',
                              action.key === 'reject' && 'hover:text-accent-red',
                            )}
                          >
                            {action.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </PageContainer>
  )
}
