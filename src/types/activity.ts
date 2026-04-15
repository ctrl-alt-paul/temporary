/**
 * Activity feed types — shared between the service, hook, and components.
 * Wire format matches `server/services/activityFeedService.js`'s response.
 *
 * @module types/activity
 */

/** Logical entity bucket — drives row icons + click navigation. */
export type ActivityEntityType = 'task' | 'job' | 'deliverable' | 'gate' | 'proposal' | 'scan' | 'project' | string

export interface ActivityItem {
  id: string
  /** ISO timestamp, server-side UTC. UI formats via dateTimeFormat. */
  timestamp: string
  /** audit_log.event_type — exact string. */
  event_type: string
  entity_type: ActivityEntityType | null
  entity_id: string | null
  project_id: string | null
  project_name: string | null
  message: string
  /** Parsed metadata_json or null. Keys vary per event_type. */
  metadata: Record<string, unknown> | null
  /** Enriched: latest task_run_attempt duration (task events only). */
  duration_sec: number | null
  /** Enriched: latest task_run_attempt cost (task events only). */
  cost_usd: number | null
  /** Phase B (spec 04 audit_log extension) — null in Phase A. */
  actor: string | null
  /** Phase B — null in Phase A. */
  tool_name: string | null
}

export interface ActivityFilters {
  /** Comma-separated or array. Omit for cross-project. */
  project_id?: string | string[]
  entity_type?: ActivityEntityType | ActivityEntityType[]
  event_type?: string | string[]
  /** Pagination cursor — return rows older than this ISO. */
  before?: string
  /** Polling cursor — return rows newer than this ISO. */
  since?: string
  limit?: number
}

export interface ActivityFeedResponse {
  items: ActivityItem[]
  /** Oldest timestamp in current page; null when fewer than `limit` returned. */
  next_cursor: string | null
}
