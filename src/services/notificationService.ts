/**
 * Notification service — typed wrappers around /api/v2/notifications endpoints.
 * Used by useNotificationsV2 hook and NotificationCenterPage.
 */
import { fetchJson } from '@/services/apiClient'
import type { NotificationV2, UnreadCounts } from '@/types/notification'

const V2 = '/v2/notifications'

/** Fetch unread count — tiny payload, polled at 5s. */
export async function getUnreadCount(): Promise<UnreadCounts> {
  return fetchJson<UnreadCounts>(`${V2}/unread-count`)
}

/** Fetch notification list with filters. */
export async function listNotifications(params: {
  severity?: string
  project_id?: string
  type?: string
  unread?: boolean
  since?: string
  search?: string
  archived?: boolean
  limit?: number
} = {}): Promise<{ notifications: NotificationV2[] }> {
  const qs = new URLSearchParams()
  if (params.severity) qs.set('severity', params.severity)
  if (params.project_id) qs.set('project_id', params.project_id)
  if (params.type) qs.set('type', params.type)
  if (params.unread) qs.set('unread', 'true')
  if (params.since) qs.set('since', params.since)
  if (params.search) qs.set('search', params.search)
  if (params.archived) qs.set('archived', 'true')
  if (params.limit) qs.set('limit', String(params.limit))
  const query = qs.toString()
  return fetchJson<{ notifications: NotificationV2[] }>(`${V2}${query ? '?' + query : ''}`)
}

/** Mark a single notification as read. */
export async function markRead(id: string): Promise<void> {
  await fetchJson(`${V2}/${id}/read`, { method: 'POST' })
}

/** Archive a notification. */
export async function archive(id: string): Promise<void> {
  await fetchJson(`${V2}/${id}/archive`, { method: 'POST' })
}

/** Pin/unpin a notification. */
export async function pin(id: string, pinned: boolean): Promise<void> {
  await fetchJson(`${V2}/${id}/pin`, { method: 'POST', body: JSON.stringify({ pinned }) })
}

/** Snooze a notification. */
export async function snooze(id: string, durationMinutes: number): Promise<void> {
  await fetchJson(`${V2}/${id}/snooze`, { method: 'POST', body: JSON.stringify({ duration_minutes: durationMinutes }) })
}

/** Execute an action on a notification (approve/reject/retry/view). */
export async function executeAction(id: string, key: string, payload?: Record<string, unknown>): Promise<unknown> {
  return fetchJson(`${V2}/${id}/action`, { method: 'POST', body: JSON.stringify({ key, payload }) })
}

/** Mark all read, optionally filtered by project. */
export async function markAllRead(projectId?: string): Promise<{ marked: number }> {
  return fetchJson<{ marked: number }>(`${V2}/mark-all-read`, {
    method: 'POST',
    body: JSON.stringify(projectId ? { project_id: projectId } : {}),
  })
}

/** Bulk archive by ids. */
export async function bulkArchive(ids: string[]): Promise<{ archived: number }> {
  return fetchJson<{ archived: number }>(`${V2}/bulk-archive`, {
    method: 'POST',
    body: JSON.stringify({ ids }),
  })
}

/** Bulk pin/unpin by ids. */
export async function bulkPin(ids: string[], pinned: boolean): Promise<{ updated: number }> {
  return fetchJson<{ updated: number }>(`${V2}/bulk-pin`, {
    method: 'POST',
    body: JSON.stringify({ ids, pinned }),
  })
}
