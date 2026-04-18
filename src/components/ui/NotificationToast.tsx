/**
 * NotificationToast — real-time toast popups with severity-based behaviour.
 * info=6s auto-dismiss, warn=12s, error=sticky, critical=sticky+overlay.
 * Stacks up to 3 non-sticky; sticky collapse to "N unread" chip if >2.
 *
 * Spec: docs/dex/09e-frontend-bell.md §2
 */
import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, AlertCircle, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { NotificationV2 } from '@/types/notification'

const DISMISS_MS = { info: 6000, warn: 12000, error: 0, critical: 0 } as const
const MAX_NON_STICKY = 3

interface NotificationToastProps {
  notifications: NotificationV2[]
  onMarkRead: (id: string) => void
}

const TOAST_CONFIG = {
  info:     { Icon: Info,          border: 'border-accent-cyan/30',  bg: 'bg-accent-cyan/5',  icon: 'text-accent-cyan',  glow: '0 0 12px rgba(0, 240, 255, 0.15)' },
  warn:     { Icon: AlertTriangle, border: 'border-accent-amber/30', bg: 'bg-accent-amber/5', icon: 'text-accent-amber', glow: '0 0 12px rgba(255, 170, 0, 0.15)' },
  error:    { Icon: AlertCircle,   border: 'border-accent-red/30',   bg: 'bg-accent-red/5',   icon: 'text-accent-red',   glow: '0 0 12px rgba(255, 51, 85, 0.15)' },
  critical: { Icon: AlertCircle,   border: 'border-accent-red/50',   bg: 'bg-accent-red/10',  icon: 'text-accent-red',   glow: '0 0 20px rgba(255, 51, 85, 0.3)' },
} as const

function ToastItem({ notification, onDismiss, onMarkRead }: {
  notification: NotificationV2
  onDismiss: (id: string) => void
  onMarkRead: (id: string) => void
}) {
  const navigate = useNavigate()
  const severity = (notification.severity || 'info') as keyof typeof TOAST_CONFIG
  const config = TOAST_CONFIG[severity] || TOAST_CONFIG.info
  const { Icon } = config
  const dismissMs = DISMISS_MS[severity] || 0

  // Dismissing a toast must persist read-state to the server. Otherwise the
  // same notifications resurrect as toasts every time the drawer remounts
  // (page navigation, refresh, tab switch). Gloworm 2.1: Paul saw the same
  // 16 notifications pop up every page refresh because only click-through
  // marked them read, not X-button or auto-dismiss.
  const dismissAndMarkRead = useCallback(() => {
    onMarkRead(notification.id)
    onDismiss(notification.id)
  }, [notification.id, onMarkRead, onDismiss])

  useEffect(() => {
    if (!dismissMs) return
    const timer = setTimeout(dismissAndMarkRead, dismissMs)
    return () => clearTimeout(timer)
  }, [dismissMs, dismissAndMarkRead])

  const handleClick = () => {
    onMarkRead(notification.id)
    if (notification.deep_link) navigate(notification.deep_link)
    onDismiss(notification.id)
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 60, scale: 0.95 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: 60, scale: 0.95 }}
      transition={{ duration: 0.2 }}
      onClick={handleClick}
      className={cn(
        'relative flex items-start gap-3 p-3 rounded-lg border backdrop-blur-md cursor-pointer',
        'bg-bg-secondary/95 shadow-elevated hover:bg-bg-hover transition-colors',
        'min-w-[300px] max-w-[380px]',
        config.border, config.bg,
      )}
      style={{ boxShadow: config.glow }}
    >
      <Icon className={cn('w-5 h-5 flex-shrink-0 mt-0.5', config.icon)} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-text-primary truncate">{notification.title}</p>
        {notification.body && (
          <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">{notification.body}</p>
        )}
        <p className="text-[10px] text-text-tertiary mt-1">
          {new Date(notification.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        </p>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); dismissAndMarkRead() }}
        className="flex-shrink-0 p-0.5 rounded text-text-tertiary hover:text-text-primary transition-colors"
      >
        <X size={14} />
      </button>
    </motion.div>
  )
}

export function NotificationToast({ notifications, onMarkRead }: NotificationToastProps) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  const handleDismiss = useCallback((id: string) => {
    setDismissed((prev) => new Set(prev).add(id))
  }, [])

  const unread = notifications.filter((n) => !n.read_at && !dismissed.has(n.id))
  const nonSticky = unread.filter(n => n.severity === 'info' || n.severity === 'warn').slice(0, MAX_NON_STICKY)
  const sticky = unread.filter(n => n.severity === 'error' || n.severity === 'critical')

  return (
    <div className="fixed top-3 right-3 z-[400] flex flex-col gap-2 pointer-events-none" style={{ zIndex: 400 }}>
      <AnimatePresence mode="popLayout">
        {nonSticky.map((n) => (
          <div key={n.id} className="pointer-events-auto">
            <ToastItem notification={n} onDismiss={handleDismiss} onMarkRead={onMarkRead} />
          </div>
        ))}
        {sticky.slice(0, 2).map((n) => (
          <div key={n.id} className="pointer-events-auto">
            <ToastItem notification={n} onDismiss={handleDismiss} onMarkRead={onMarkRead} />
          </div>
        ))}
        {sticky.length > 2 && (
          <motion.div
            key="sticky-overflow"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="pointer-events-auto px-3 py-1.5 rounded-lg bg-accent-red/10 border border-accent-red/30 text-accent-red text-xs font-medium"
          >
            {sticky.length - 2} more critical notification{sticky.length - 2 > 1 ? 's' : ''}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
