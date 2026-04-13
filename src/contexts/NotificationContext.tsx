/**
 * NotificationContext — shared notification state provider.
 * Wraps useNotifications hook so the bell, toast, and any other consumer
 * share the same SSE connection and state.
 */
import { createContext, useContext } from 'react'
import { useNotifications, type Notification } from '@/hooks/useNotifications'

interface NotificationContextValue {
  notifications: Notification[]
  unreadCount: number
  connected: boolean
  markRead: (id: string) => void
  markAllRead: () => void
  dismiss: (id: string) => void
  clearAll: () => void
}

const NotificationCtx = createContext<NotificationContextValue | null>(null)

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const value = useNotifications()
  return <NotificationCtx.Provider value={value}>{children}</NotificationCtx.Provider>
}

export function useNotificationContext(): NotificationContextValue {
  const ctx = useContext(NotificationCtx)
  if (!ctx) throw new Error('useNotificationContext must be used within NotificationProvider')
  return ctx
}
