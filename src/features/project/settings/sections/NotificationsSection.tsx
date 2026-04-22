/**
 * Notifications pill — per-project mode (A2 path).
 *
 * Writes notification_preferences rows with scope='project'; the existing
 * dispatcher `resolvePreference` cascade consults them at send time
 * (notificationDispatcher.js:321-325). Phase 2 ships fully wired — no
 * Phase 3 resolver work needed.
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §4.
 * @module features/project/settings/sections/NotificationsSection
 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Loader2, ExternalLink } from 'lucide-react'
import {
  getProjectNotificationPreference,
  setProjectNotificationPreference,
  modeToChannels,
  channelsToMode,
  type NotificationMode,
} from '@/services/NotificationPreferencesService'
import { SettingRow, SettingSection } from '@/features/dex/settings/SettingRow'

interface Props {
  projectId: string
}

const MODE_OPTIONS: { value: NotificationMode; label: string; desc: string }[] = [
  { value: 'notify_auto_proceed', label: 'Notify on every event', desc: 'All channels on (app + telegram + chat).' },
  { value: 'pause_on_issue', label: 'Pause on issue', desc: 'App + chat; no telegram except critical escalations.' },
  { value: 'silent_auto_proceed', label: 'Silent auto-proceed', desc: 'App only; read summary at the end.' },
]

export function NotificationsSection({ projectId }: Props) {
  const queryClient = useQueryClient()

  const prefQuery = useQuery({
    queryKey: ['project-notif-pref', projectId],
    queryFn: () => getProjectNotificationPreference(projectId),
    staleTime: 10_000,
  })

  const [mode, setMode] = useState<NotificationMode>(channelsToMode(null))
  useEffect(() => {
    if (prefQuery.data !== undefined) {
      setMode(channelsToMode(prefQuery.data?.channels_json ?? null))
    }
  }, [prefQuery.data])

  const mutation = useMutation({
    mutationFn: (next: NotificationMode) => setProjectNotificationPreference(projectId, {
      channels_json: modeToChannels(next),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project-notif-pref', projectId] }),
  })

  if (prefQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading…</span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <SettingSection title="Per-project notification mode">
        <SettingRow
          label={<span className="inline-flex items-center gap-1.5"><Bell className="w-3 h-3 text-accent-cyan" /> Notification mode</span>}
          description="Controls how events for THIS project are routed. Global channel settings, quiet hours, and digest timing live in Dex HQ Settings."
          controlClassName="w-72"
        >
          <select
            value={mode}
            onChange={e => {
              const next = e.target.value as NotificationMode
              setMode(next)
              mutation.mutate(next)
            }}
            disabled={mutation.isPending}
            className="w-full min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary focus:outline-none focus:border-accent-cyan/50"
          >
            {MODE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </SettingRow>
      </SettingSection>

      <div className="rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2 text-[10px] text-text-tertiary leading-relaxed space-y-1">
        <p><strong className="text-text-secondary">Mode detail:</strong> {MODE_OPTIONS.find(o => o.value === mode)?.desc}</p>
        <p>
          <strong className="text-text-secondary">Storage (A2):</strong> writes a <code>notification_preferences</code>
          {' '}row with <code>scope='project'</code>. Dispatcher already consults it — no Phase 3 work needed for notifications.
        </p>
      </div>

      <a
        href="/dex-hq/settings"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-accent-cyan/80 hover:text-accent-cyan"
      >
        <ExternalLink className="w-3 h-3" />
        <span>Open Dex HQ Settings → Notifications for global channel routing</span>
      </a>
    </div>
  )
}
