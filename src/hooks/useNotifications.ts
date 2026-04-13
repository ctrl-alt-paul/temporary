/**
 * useNotifications — polls GET /api/notifications for dashboard notifications.
 * 30s interval, lightweight, no long-lived connections.
 */
import { useState, useCallback, useRef, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchJson } from '@/services/apiClient'

export interface Notification {
  id: string
  timestamp: string
  type: 'job_complete' | 'job_failed' | 'info'
  title: string
  message?: string
  metadata?: {
    job_id?: string
    job_type?: string
  }
  read: boolean
}

interface ServerNotification {
  id: string
  timestamp: string
  type: string
  title: string
  message?: string
  metadata?: { job_id?: string; job_type?: string }
}

const POLL_INTERVAL = 30_000

export function useNotifications() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const seenIds = useRef<Set<string>>(new Set())

  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => fetchJson<{ notifications: ServerNotification[] }>('/notifications'),
    refetchInterval: POLL_INTERVAL,
    refetchOnWindowFocus: true,
  })

  useEffect(() => {
    if (!data?.notifications) return
    const incoming = data.notifications
    let changed = false

    for (const n of incoming) {
      if (!seenIds.current.has(n.id)) {
        seenIds.current.add(n.id)
        changed = true
      }
    }

    if (changed) {
      setNotifications((prev) => {
        const existingIds = new Set(prev.map((p) => p.id))
        const newOnes: Notification[] = incoming
          .filter((n) => !existingIds.has(n.id))
          .map((n) => ({
            id: n.id,
            timestamp: n.timestamp,
            type: n.type as Notification['type'],
            title: n.title,
            message: n.message,
            metadata: n.metadata,
            read: false,
          }))
        return [...newOnes, ...prev].slice(0, 50)
      })
    }
  }, [data])

  const unreadCount = notifications.filter((n) => !n.read).length

  const markRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    )
  }, [])

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
  }, [])

  const dismiss = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id))
  }, [])

  const clearAll = useCallback(() => {
    setNotifications([])
  }, [])

  return { notifications, unreadCount, connected: true, markRead, markAllRead, dismiss, clearAll }
}
