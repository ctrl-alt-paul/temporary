/** Persistent notification from the v2 notifications table. */
export interface NotificationV2 {
  id: string
  event_type: string
  severity: 'info' | 'warn' | 'error' | 'critical'
  title: string
  body: string | null
  project_id: string | null
  entity_type: string | null
  entity_id: string | null
  audit_log_id: string | null
  actions_json: string | null
  channels_json: string | null
  deep_link: string | null
  created_at: string
  read_at: string | null
  snooze_until: string | null
  archived_at: string | null
  pinned: number
  bundled_into: string | null
  bundle_key: string | null
  bundle_count: number
}

/** Parsed action from actions_json. */
export interface NotificationAction {
  key: string
  label: string
  payload?: Record<string, unknown>
  confirm?: boolean
}

/** Unread count response from /api/v2/notifications/unread-count. */
export interface UnreadCounts {
  total: number
  by_severity: {
    info: number
    warn: number
    error: number
    critical: number
  }
}
