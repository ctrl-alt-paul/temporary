/**
 * NotificationBell — bell icon with unread badge and severity-based dropdown.
 * Sits in the StatusBar. Now backed by persistent v2 notifications (Phase C).
 *
 * Spec: docs/dex/09e-frontend-bell.md §1
 */
import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate, Link } from 'react-router-dom'
import { Bell, AlertTriangle, AlertCircle, Info, CheckCheck, ExternalLink } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { NotificationV2, NotificationAction } from '@/types/notification'

interface NotificationBellProps {
  notifications: NotificationV2[]
  unreadCount: number
  countsBySeverity: { info: number; warn: number; error: number; critical: number }
  onMarkRead: (id: string) => void
  onMarkAllRead: () => void
}

/** Severity → icon + colour mapping. Uses existing Tailwind token classes. */
const SEVERITY_CONFIG = {
  info:     { Icon: Info,          colour: 'text-accent-cyan',   bg: 'bg-accent-cyan/[0.03]' },
  warn:     { Icon: AlertTriangle, colour: 'text-accent-amber',  bg: 'bg-accent-amber/[0.03]' },
  error:    { Icon: AlertCircle,   colour: 'text-accent-red',    bg: 'bg-accent-red/[0.03]' },
  critical: { Icon: AlertCircle,   colour: 'text-accent-red',    bg: 'bg-accent-red/[0.06]' },
} as const

function formatTime(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const diffMs = now.getTime() - d.getTime()
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function parseActions(actionsJson: string | null): NotificationAction[] {
  if (!actionsJson) return []
  try { return JSON.parse(actionsJson) } catch { return [] }
}

function NotificationRow({ notification, onMarkRead }: {
  notification: NotificationV2
  onMarkRead: (id: string) => void
}) {
  const navigate = useNavigate()
  const severity = (notification.severity || 'info') as keyof typeof SEVERITY_CONFIG
  const config = SEVERITY_CONFIG[severity] || SEVERITY_CONFIG.info
  const { Icon } = config
  const isUnread = !notification.read_at
  const actions = parseActions(notification.actions_json)

  const handleClick = () => {
    onMarkRead(notification.id)
    if (notification.deep_link) {
      navigate(notification.deep_link)
    }
  }

  return (
    <div
      onClick={handleClick}
      className={cn(
        'flex items-start gap-2.5 px-3 py-2.5 cursor-pointer transition-colors',
        'hover:bg-bg-hover border-b border-border-subtle last:border-b-0',
        isUnread && config.bg,
      )}
    >
      <Icon className={cn('w-4 h-4 flex-shrink-0 mt-0.5', config.colour)} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <p className={cn(
            'text-xs truncate',
            isUnread ? 'text-text-primary font-medium' : 'text-text-secondary',
          )}>
            {notification.title}
          </p>
          {isUnread && (
            <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', severity === 'critical' ? 'bg-accent-red' : 'bg-accent-cyan')} />
          )}
        </div>
        {notification.body && (
          <p className="text-[11px] text-text-tertiary mt-0.5 line-clamp-1">
            {notification.body}
          </p>
        )}
        <div className="flex items-center gap-2 mt-0.5">
          <p className="text-[10px] text-text-tertiary">{formatTime(notification.created_at)}</p>
          {notification.bundle_count > 1 && (
            <span className="text-[10px] text-text-tertiary">+{notification.bundle_count - 1} more</span>
          )}
        </div>
        {/* Inline action buttons for actionable notifications */}
        {actions.length > 0 && isUnread && (
          <div className="flex gap-1.5 mt-1.5">
            {actions.filter(a => a.key !== 'view').slice(0, 3).map(action => (
              <button
                key={action.key}
                onClick={(e) => {
                  e.stopPropagation()
                  fetch(`/api/v2/notifications/${notification.id}/action`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ key: action.key, payload: action.payload }),
                  }).then(() => onMarkRead(notification.id))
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
  )
}

export function NotificationBell({
  notifications, unreadCount, countsBySeverity, onMarkRead, onMarkAllRead,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const bellRef = useRef<HTMLButtonElement>(null)
  const hasCritical = countsBySeverity.critical > 0

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (
        panelRef.current && !panelRef.current.contains(e.target as Node) &&
        bellRef.current && !bellRef.current.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div className="relative">
      <button
        ref={bellRef}
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v) }}
        className={cn(
          'relative p-1 rounded-md transition-colors',
          'text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary',
          open && 'text-text-primary bg-bg-tertiary',
        )}
        title="Notifications"
      >
        <Bell size={15} />
        {unreadCount > 0 && (
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className={cn(
              'absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1',
              'flex items-center justify-center rounded-full',
              'text-bg-primary text-[9px] font-bold',
              hasCritical
                ? 'bg-accent-red shadow-[0_0_8px_rgba(255,51,85,0.5)]'
                : 'bg-accent-cyan shadow-[0_0_8px_rgba(0,240,255,0.4)]',
            )}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </motion.span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className={cn(
              'absolute right-0 top-full mt-2 z-[400]',
              'w-[360px] max-h-[440px] rounded-lg overflow-hidden',
              'bg-bg-secondary border border-border shadow-elevated',
              'flex flex-col',
            )}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-border">
              <span className="text-xs font-semibold text-text-primary">
                Notifications
                {unreadCount > 0 && (
                  <span className="ml-1.5 text-accent-cyan">({unreadCount})</span>
                )}
              </span>
              {unreadCount > 0 && (
                <button
                  onClick={onMarkAllRead}
                  className="p-1 rounded text-text-tertiary hover:text-accent-cyan transition-colors"
                  title="Mark all read"
                >
                  <CheckCheck size={13} />
                </button>
              )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto overscroll-contain">
              {notifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-text-tertiary">
                  <Bell size={24} className="mb-2 opacity-40" />
                  <p className="text-xs">No notifications yet</p>
                </div>
              ) : (
                notifications.slice(0, 20).map((n) => (
                  <NotificationRow
                    key={n.id}
                    notification={n}
                    onMarkRead={onMarkRead}
                  />
                ))
              )}
            </div>

            {/* Footer — View all link */}
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className={cn(
                'flex items-center justify-center gap-1.5 px-3 py-2 border-t border-border',
                'text-xs text-text-tertiary hover:text-accent-cyan transition-colors',
              )}
            >
              View all <ExternalLink size={11} />
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
