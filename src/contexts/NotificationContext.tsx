/**
 * NotificationContext — shared notification state provider.
 * Now backed by the persistent v2 notifications table (Phase C).
 * Wraps useNotificationsV2 so the bell, toast, and any other consumer
 * share the same polling state.
 */
import { createContext, useContext } from 'react'
import { useNotificationsV2 } from '@/hooks/useNotificationsV2'
import type { NotificationV2 } from '@/types/notification'

interface NotificationContextValue {
  notifications: NotificationV2[]
  unreadCount: number
  countsBySeverity: { info: number; warn: number; error: number; critical: number }
  markRead: (id: string) => Promise<void>
  markAllRead: () => Promise<void>
  invalidate: () => void
}

const NotificationCtx = createContext<NotificationContextValue | null>(null)

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const value = useNotificationsV2()
  return <NotificationCtx.Provider value={value}>{children}</NotificationCtx.Provider>
}

export function useNotificationContext(): NotificationContextValue {
  const ctx = useContext(NotificationCtx)
  if (!ctx) throw new Error('useNotificationContext must be used within NotificationProvider')
  return ctx
}
