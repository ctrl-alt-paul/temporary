/**
 * Per-project notification preferences — typed wrapper for
 * /api/dex/notification-preferences/project/:projectId.
 *
 * Phase 2 Notifications pill writes a single notification_preferences row
 * with scope='project'. Existing `notificationDispatcher.resolvePreference`
 * cascade consults these rows — no dispatcher change in Phase 2 (Decision
 * A2, locked 2026-04-22).
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §4 Notifications;
 *       docs/dex/phase-2-projects-settings/06-backend-contract.md §New endpoint.
 * @module services/NotificationPreferencesService
 */
import { fetchJson } from '@/services/apiClient'

export type NotificationMode = 'pause_on_issue' | 'notify_auto_proceed' | 'silent_auto_proceed'

export interface ChannelsJson {
  app?: boolean
  telegram?: boolean
  chat?: boolean
}

export interface ProjectNotificationPreference {
  id: string
  scope: 'project'
  project_id: string
  channels_json: ChannelsJson
  muted: number
  severity_floor: string | null
  subscription_level: string | null
  quiet_hours_json: string | null
  updated_at: string
}

/** Fetch the single per-project preference row (null when unset). */
export async function getProjectNotificationPreference(
  projectId: string,
): Promise<ProjectNotificationPreference | null> {
  const data = await fetchJson<{ preference: ProjectNotificationPreference | null }>(
    `/dex/notification-preferences/project/${projectId}`,
  )
  return data.preference
}

/** Idempotent upsert of the per-project preference row. */
export async function setProjectNotificationPreference(
  projectId: string,
  input: {
    channels_json: ChannelsJson
    muted?: boolean
    severity_floor?: string | null
  },
): Promise<void> {
  await fetchJson(`/dex/notification-preferences/project/${projectId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

/**
 * Map the UX mode selector to a channels_json bundle (A2 contract).
 *
 * - `notify_auto_proceed` — every significant event pings CEO (all channels on).
 * - `pause_on_issue`      — app + chat; silence Telegram so the phone only
 *                            buzzes on explicit escalation paths (critical
 *                            severity events still honour their own rules).
 * - `silent_auto_proceed` — app-only; CEO reads the summary at the end.
 */
export function modeToChannels(mode: NotificationMode): ChannelsJson {
  switch (mode) {
    case 'notify_auto_proceed':
      return { app: true, telegram: true, chat: true }
    case 'pause_on_issue':
      return { app: true, telegram: false, chat: true }
    case 'silent_auto_proceed':
      return { app: true, telegram: false, chat: false }
  }
}

/**
 * Reverse-map a channels_json bundle back to a mode so the selector can
 * display the current value. Defaults to `notify_auto_proceed` when the
 * preference is missing (first-time CEO view).
 */
export function channelsToMode(channels: ChannelsJson | null | undefined): NotificationMode {
  if (!channels) return 'notify_auto_proceed'
  if (channels.telegram) return 'notify_auto_proceed'
  if (channels.chat === false) return 'silent_auto_proceed'
  return 'pause_on_issue'
}
