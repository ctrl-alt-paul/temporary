/**
 * NotificationToast — real-time toast popups for incoming notifications.
 * Auto-dismiss after 6s, stacks up to 3 visible, click to navigate to job.
 */
import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { CheckCircle, XCircle, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Notification } from '@/hooks/useNotifications'

const AUTO_DISMISS_MS = 6000
const MAX_VISIBLE = 3

interface NotificationToastProps {
  notifications: Notification[]
  onDismiss: (id: string) => void
  onMarkRead: (id: string) => void
}

const TOAST_ICON = {
  job_complete: CheckCircle,
  job_failed: XCircle,
  info: Info,
} as const

const TOAST_STYLES = {
  job_complete: {
    border: 'border-accent-green/30',
    bg: 'bg-accent-green/5',
    icon: 'text-accent-green',
    glow: '0 0 12px rgba(0, 255, 136, 0.15)',
  },
  job_failed: {
    border: 'border-accent-red/30',
    bg: 'bg-accent-red/5',
    icon: 'text-accent-red',
    glow: '0 0 12px rgba(255, 51, 85, 0.15)',
  },
  info: {
    border: 'border-accent-cyan/30',
    bg: 'bg-accent-cyan/5',
    icon: 'text-accent-cyan',
    glow: '0 0 12px rgba(0, 240, 255, 0.15)',
  },
} as const

function ToastItem({ notification, onDismiss, onMarkRead }: {
  notification: Notification
  onDismiss: (id: string) => void
  onMarkRead: (id: string) => void
}) {
  const navigate = useNavigate()
  const type = notification.type as keyof typeof TOAST_STYLES
  const style = TOAST_STYLES[type] || TOAST_STYLES.info
  const Icon = TOAST_ICON[type] || Info

  useEffect(() => {
    const timer = setTimeout(() => onDismiss(notification.id), AUTO_DISMISS_MS)
    return () => clearTimeout(timer)
  }, [notification.id, onDismiss])

  const handleClick = () => {
    onMarkRead(notification.id)
    if (notification.metadata?.job_id) {
      navigate('/calendar')
    }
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
        'bg-bg-secondary/95 shadow-elevated',
        'hover:bg-bg-hover transition-colors',
        'min-w-[300px] max-w-[380px]',
        style.border, style.bg,
      )}
      style={{ boxShadow: style.glow }}
    >
      <Icon className={cn('w-5 h-5 flex-shrink-0 mt-0.5', style.icon)} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-text-primary truncate">
          {notification.title}
        </p>
        {notification.message && (
          <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">
            {notification.message.replace(/^[✅❌]\s*Scheduled job (complete|failed):\s*.*?\n/, '')}
          </p>
        )}
        <p className="text-[10px] text-text-tertiary mt-1">
          {new Date(notification.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        </p>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onDismiss(notification.id) }}
        className="flex-shrink-0 p-0.5 rounded text-text-tertiary hover:text-text-primary transition-colors"
      >
        <X size={14} />
      </button>
    </motion.div>
  )
}

export function NotificationToast({ notifications, onDismiss, onMarkRead }: NotificationToastProps) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  const handleDismiss = useCallback((id: string) => {
    setDismissed((prev) => new Set(prev).add(id))
    setTimeout(() => onDismiss(id), 200)
  }, [onDismiss])

  const visible = notifications
    .filter((n) => !n.read && !dismissed.has(n.id))
    .slice(0, MAX_VISIBLE)

  return (
    <div
      className="fixed top-3 right-3 z-[400] flex flex-col gap-2 pointer-events-none"
      style={{ zIndex: 400 }}
    >
      <AnimatePresence mode="popLayout">
        {visible.map((n) => (
          <div key={n.id} className="pointer-events-auto">
            <ToastItem notification={n} onDismiss={handleDismiss} onMarkRead={onMarkRead} />
          </div>
        ))}
      </AnimatePresence>
    </div>
  )
}
