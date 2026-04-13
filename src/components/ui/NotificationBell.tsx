/**
 * NotificationBell — bell icon with unread badge and dropdown notification panel.
 * Sits in the StatusBar. Click to toggle the notification panel.
 */
import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCircle, XCircle, Info, Trash2, CheckCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Notification } from '@/hooks/useNotifications'

interface NotificationBellProps {
  notifications: Notification[]
  unreadCount: number
  onMarkRead: (id: string) => void
  onMarkAllRead: () => void
  onClearAll: () => void
}

const TYPE_ICON = {
  job_complete: CheckCircle,
  job_failed: XCircle,
  info: Info,
} as const

const TYPE_COLOUR = {
  job_complete: 'text-accent-green',
  job_failed: 'text-accent-red',
  info: 'text-accent-cyan',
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

function NotificationRow({ notification, onMarkRead }: {
  notification: Notification
  onMarkRead: (id: string) => void
}) {
  const navigate = useNavigate()
  const type = notification.type as keyof typeof TYPE_ICON
  const Icon = TYPE_ICON[type] || Info
  const colour = TYPE_COLOUR[type] || 'text-accent-cyan'

  const handleClick = () => {
    onMarkRead(notification.id)
    if (notification.metadata?.job_id) {
      navigate('/calendar')
    }
  }

  return (
    <div
      onClick={handleClick}
      className={cn(
        'flex items-start gap-2.5 px-3 py-2.5 cursor-pointer transition-colors',
        'hover:bg-bg-hover border-b border-border-subtle last:border-b-0',
        !notification.read && 'bg-accent-cyan/[0.03]',
      )}
    >
      <Icon className={cn('w-4 h-4 flex-shrink-0 mt-0.5', colour)} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <p className={cn(
            'text-xs truncate',
            notification.read ? 'text-text-secondary' : 'text-text-primary font-medium',
          )}>
            {notification.title}
          </p>
          {!notification.read && (
            <span className="w-1.5 h-1.5 rounded-full bg-accent-cyan flex-shrink-0" />
          )}
        </div>
        {notification.message && (
          <p className="text-[11px] text-text-tertiary mt-0.5 line-clamp-1">
            {notification.message.replace(/^[✅❌]\s*Scheduled job (complete|failed):\s*.*?\n/, '')}
          </p>
        )}
        <p className="text-[10px] text-text-tertiary mt-0.5">{formatTime(notification.timestamp)}</p>
      </div>
    </div>
  )
}

export function NotificationBell({
  notifications, unreadCount, onMarkRead, onMarkAllRead, onClearAll,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const bellRef = useRef<HTMLButtonElement>(null)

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
              'bg-accent-cyan text-bg-primary text-[9px] font-bold',
              'shadow-[0_0_8px_rgba(0,240,255,0.4)]',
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
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    onClick={onMarkAllRead}
                    className="p-1 rounded text-text-tertiary hover:text-accent-cyan transition-colors"
                    title="Mark all read"
                  >
                    <CheckCheck size={13} />
                  </button>
                )}
                {notifications.length > 0 && (
                  <button
                    onClick={onClearAll}
                    className="p-1 rounded text-text-tertiary hover:text-accent-red transition-colors"
                    title="Clear all"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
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
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
