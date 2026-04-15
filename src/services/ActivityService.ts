/**
 * Activity feed API client. Thin wrapper over /api/activity/feed —
 * pagination via `before` cursor, polling for new items via `since`.
 *
 * @module services/ActivityService
 */
import { fetchJson } from './apiClient'
import type { ActivityFeedResponse, ActivityFilters } from '@/types/activity'

/** Build a query string from the filter object, joining list-valued fields with commas. */
function buildQuery(filters: ActivityFilters): string {
  const params = new URLSearchParams()
  const join = (v: string | string[] | undefined) => Array.isArray(v) ? v.join(',') : v
  if (filters.project_id) params.set('project_id', join(filters.project_id) ?? '')
  if (filters.entity_type) params.set('entity_type', join(filters.entity_type) ?? '')
  if (filters.event_type) params.set('event_type', join(filters.event_type) ?? '')
  if (filters.before) params.set('before', filters.before)
  if (filters.since) params.set('since', filters.since)
  if (filters.limit != null) params.set('limit', String(filters.limit))
  return params.toString()
}

/** Fetch a page of activity items. */
export async function getActivityFeed(filters: ActivityFilters = {}): Promise<ActivityFeedResponse> {
  const qs = buildQuery(filters)
  return fetchJson<ActivityFeedResponse>(`/activity/feed${qs ? `?${qs}` : ''}`)
}
