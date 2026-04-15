/**
 * useActivityFeed — wraps the activity API in React Query's infinite-query
 * pattern. Provides pages (older via `before` cursor) plus a head-poll
 * (newer items via `since` cursor every N seconds).
 *
 * Used by ActivityFeed component and (Phase B) the Dex HQ Activity tab.
 *
 * @module hooks/useActivityFeed
 */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { getActivityFeed } from '@/services/ActivityService'
import type { ActivityFilters, ActivityItem, ActivityFeedResponse } from '@/types/activity'

interface UseActivityFeedOptions {
  filters?: ActivityFilters
  /** Polling interval for new items (ms). Default 10s. Set to 0 to disable. */
  pollInterval?: number
  /** Page size for infinite scroll. Default 50. Capped backend-side at 200. */
  pageSize?: number
}

interface UseActivityFeedResult {
  /** Flat list of all loaded items, deduped, sorted newest-first. */
  items: ActivityItem[]
  isLoading: boolean
  isFetchingNextPage: boolean
  hasNextPage: boolean
  fetchNextPage: () => void
  /** True while the head-poll is checking for new items. */
  isPolling: boolean
}

/**
 * Hook entry point. Filters object is shallow-compared for query-key stability —
 * pass a memoised object from the consumer to avoid unnecessary refetches.
 */
export function useActivityFeed({ filters = {}, pollInterval = 10_000, pageSize = 50 }: UseActivityFeedOptions = {}): UseActivityFeedResult {
  // Stable query-key derivation. JSON.stringify gives shallow value-equality.
  const filterKey = JSON.stringify(filters)

  // Infinite query — pages older-than-cursor.
  const infiniteQ = useInfiniteQuery({
    queryKey: ['activity-feed', filterKey],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => getActivityFeed({ ...filters, before: pageParam, limit: pageSize }),
    getNextPageParam: (lastPage: ActivityFeedResponse) => lastPage.next_cursor ?? undefined,
  })

  // Compute newest-loaded timestamp so the head-poll only asks for items
  // strictly newer than what we already have.
  const newestTimestamp = useMemo(() => {
    const firstPage = infiniteQ.data?.pages?.[0]
    return firstPage?.items?.[0]?.timestamp
  }, [infiniteQ.data])

  // Head poll for new items. Disabled when first load hasn't arrived OR when
  // the consumer set pollInterval = 0.
  const headQ = useQuery({
    queryKey: ['activity-feed-head', filterKey, newestTimestamp],
    queryFn: () => getActivityFeed({ ...filters, since: newestTimestamp, limit: pageSize }),
    enabled: pollInterval > 0 && !!newestTimestamp,
    refetchInterval: pollInterval,
    refetchIntervalInBackground: false,
  })

  // Merge: head items + all infinite pages, dedup by id, newest-first.
  const items = useMemo(() => {
    const headItems = headQ.data?.items ?? []
    const pageItems = infiniteQ.data?.pages?.flatMap((p) => p.items) ?? []
    const seen = new Set<string>()
    const merged: ActivityItem[] = []
    for (const it of [...headItems, ...pageItems]) {
      if (seen.has(it.id)) continue
      seen.add(it.id)
      merged.push(it)
    }
    // Sort safety net — should already be newest-first.
    merged.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0))
    return merged
  }, [headQ.data, infiniteQ.data])

  return {
    items,
    isLoading: infiniteQ.isLoading,
    isFetchingNextPage: infiniteQ.isFetchingNextPage,
    hasNextPage: infiniteQ.hasNextPage ?? false,
    fetchNextPage: () => { infiniteQ.fetchNextPage() },
    isPolling: headQ.isFetching,
  }
}
