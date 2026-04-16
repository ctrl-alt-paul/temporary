/**
 * useNotificationsV2 — persistent notification polling replacing the legacy
 * in-memory hook. Adaptive: 5s unread-count + 30s full list. Page Visibility
 * halts polling when tab is backgrounded.
 *
 * Spec: docs/dex/09e-frontend-bell.md §3
 */
import { useEffect, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getUnreadCount, listNotifications, markRead, markAllRead as markAllReadApi } from '@/services/notificationService'
import type { NotificationV2, UnreadCounts } from '@/types/notification'

const FAST_INTERVAL = 5_000
const FULL_INTERVAL = 30_000

export function useNotificationsV2() {
  const queryClient = useQueryClient()

  // Fast poll: unread count every 5s (tiny payload)
  const { data: counts } = useQuery<UnreadCounts>({
    queryKey: ['notif-v2-count'],
    queryFn: getUnreadCount,
    refetchInterval: FAST_INTERVAL,
    refetchOnWindowFocus: true,
  })

  // Full list: refetch when count changes or every 30s
  const { data: listData } = useQuery<{ notifications: NotificationV2[] }>({
    queryKey: ['notif-v2-list', counts?.total],
    queryFn: () => listNotifications({ unread: false, limit: 20 }),
    refetchInterval: FULL_INTERVAL,
    refetchOnWindowFocus: true,
  })

  // Page Visibility: halt polling when tab is hidden, refresh on focus
  useEffect(() => {
    const handler = () => {
      if (document.hidden) {
        queryClient.cancelQueries({ queryKey: ['notif-v2-count'] })
        queryClient.cancelQueries({ queryKey: ['notif-v2-list'] })
      } else {
        queryClient.invalidateQueries({ queryKey: ['notif-v2-count'] })
        queryClient.invalidateQueries({ queryKey: ['notif-v2-list'] })
      }
    }
    document.addEventListener('visibilitychange', handler)
    return () => document.removeEventListener('visibilitychange', handler)
  }, [queryClient])

  const handleMarkRead = useCallback(async (id: string) => {
    await markRead(id)
    queryClient.invalidateQueries({ queryKey: ['notif-v2-count'] })
    queryClient.invalidateQueries({ queryKey: ['notif-v2-list'] })
  }, [queryClient])

  const handleMarkAllRead = useCallback(async () => {
    await markAllReadApi()
    queryClient.invalidateQueries({ queryKey: ['notif-v2-count'] })
    queryClient.invalidateQueries({ queryKey: ['notif-v2-list'] })
  }, [queryClient])

  return {
    notifications: listData?.notifications ?? [],
    unreadCount: counts?.total ?? 0,
    countsBySeverity: counts?.by_severity ?? { info: 0, warn: 0, error: 0, critical: 0 },
    markRead: handleMarkRead,
    markAllRead: handleMarkAllRead,
    invalidate: () => {
      queryClient.invalidateQueries({ queryKey: ['notif-v2-count'] })
      queryClient.invalidateQueries({ queryKey: ['notif-v2-list'] })
    },
  }
}
