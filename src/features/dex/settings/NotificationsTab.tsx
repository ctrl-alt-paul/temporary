/**
 * Notifications settings tab — Telegram config, digest, polling cadences,
 * quiet hours, bundling. Manages dex_settings keys + notification_preferences.
 * Spec: docs/dex/06-notifications-rebuild.md, docs/dex/10c-settings-page.md
 * @module features/dex/settings/NotificationsTab
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, ToggleSwitch } from '@/components/ui'
import { Send, Loader2 } from 'lucide-react'
import { fetchJson } from '@/services/apiClient'
import { cn } from '@/lib/utils'
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

/** Default channel routing per event type — sourced from dispatcher's NOTIFICATION_RULES.
 *  Extended post-Gloworm-2.1 so every event the dispatcher emits is mutable
 *  via this UI — previously task.started, plan.*, and deliverable.approved
 *  had no toggle and there was no way for a CEO to quiet them. */
const EVENT_TYPES: { key: string; label: string; category: string }[] = [
  // Tasks
  { key: 'task.started', label: 'Task started', category: 'Tasks' },
  { key: 'task.completed', label: 'Task completed', category: 'Tasks' },
  { key: 'task.failed', label: 'Task failed', category: 'Tasks' },
  { key: 'task.stalled', label: 'Task stalled', category: 'Tasks' },
  { key: 'task.reset', label: 'Task reset to queued', category: 'Tasks' },
  // Plan lifecycle (§04)
  { key: 'plan.proposed', label: 'Plan proposed', category: 'Plans' },
  { key: 'plan.approved', label: 'Plan approved', category: 'Plans' },
  { key: 'plan.materialised', label: 'Plan materialised (jobs queued)', category: 'Plans' },
  { key: 'plan.rescheduled', label: 'Plan rescheduled', category: 'Plans' },
  { key: 'plan.delayed', label: 'Plan delayed (overrun)', category: 'Plans' },
  // Pipeline
  { key: 'pipeline.gate_pending', label: 'Gate advance requested', category: 'Pipeline' },
  { key: 'pipeline.gate_rejected', label: 'Gate rejected', category: 'Pipeline' },
  { key: 'pipeline.stage_advanced', label: 'Stage advanced', category: 'Pipeline' },
  // Deliverables
  { key: 'deliverable.pending_review', label: 'Deliverable ready for review', category: 'Deliverables' },
  { key: 'deliverable.approved', label: 'Deliverable approved', category: 'Deliverables' },
  { key: 'deliverable.rejected', label: 'Deliverable rejected', category: 'Deliverables' },
  // Project
  { key: 'project.completed', label: 'Project completed', category: 'Project' },
  { key: 'cost.drift', label: 'Cost drift (actual ≥ 2× expected)', category: 'Project' },
  // Proposals
  { key: 'proposal.created_by_dex', label: 'Dex filed proposal', category: 'Proposals' },
  { key: 'proposal.validation_completed', label: 'Proposal validation complete', category: 'Proposals' },
  // Validation
  { key: 'validation.failed', label: 'Validation failed', category: 'Validation' },
  { key: 'validation.passed', label: 'Validation passed', category: 'Validation' },
  // Budget
  { key: 'budget.warn_70', label: 'Budget warning (70%)', category: 'Budget' },
  { key: 'budget.throttle_85', label: 'Budget throttle (85%)', category: 'Budget' },
  { key: 'budget.stop_95', label: 'Budget stop (95%)', category: 'Budget' },
  // Dex
  { key: 'dex.escalation_hard', label: 'Hard escalation', category: 'Dex' },
  { key: 'dex.escalation_soft', label: 'Soft escalation', category: 'Dex' },
  { key: 'dex.plan_ready_for_review', label: 'Plan ready (legacy)', category: 'Dex' },
  { key: 'dex.clarifying_question', label: 'Clarifying question', category: 'Dex' },
  { key: 'dex.subagent_consecutive_failures', label: 'Sub-agent failures', category: 'Dex' },
  { key: 'dex.approval_expired_stale', label: 'Stale approval', category: 'Dex' },
  // Providers / system
  { key: 'provider.auth_expired', label: 'Provider auth expired', category: 'Providers' },
  { key: 'provider.credits_low', label: 'Provider credits low', category: 'Providers' },
  { key: 'job.failed', label: 'Job failed', category: 'Jobs' },
  { key: 'system.daily_digest', label: 'Daily digest', category: 'System' },
  { key: 'os.definition_reverted', label: 'Definition reverted', category: 'System' },
]

/** "CEO compact" preset — mute task.started/completed/reset,
 *  plan.materialised, plan.rescheduled, deliverable.approved,
 *  validation.passed, pipeline.stage_advanced. Leaves decision-surface
 *  events (plan.proposed, deliverable.pending_review, gate requests,
 *  proposals, validation.failed, budgets, cost.drift, dex escalations)
 *  unchanged. Paul: "I only want plans, completions, and things that
 *  need my decision." */
export const CEO_COMPACT_MUTED = [
  'task.started',
  'task.completed',
  'task.reset',
  'plan.materialised',
  'plan.rescheduled',
  'plan.delayed',
  'deliverable.approved',
  'validation.passed',
  'pipeline.stage_advanced',
  'proposal.validation_completed',
]

interface EventPref {
  id: string
  event_type: string
  channels_json: string
  muted: number
}

interface Props {
  settings: DexSettingsState
}

export function NotificationsTab({ settings }: Props) {
  const [testingSend, setTestingSend] = useState(false)
  const [testResult, setTestResult] = useState<string | null>(null)

  const handleTestTelegram = async () => {
    setTestingSend(true)
    setTestResult(null)
    try {
      await fetchJson('/dex/invoke', {
        method: 'POST',
        body: JSON.stringify({
          tool: 'send_notification',
          input: { title: 'Test from Dex Settings', body: 'If you see this, Telegram is working.', severity: 'info', channels: ['telegram'] },
          ctx: { actor: 'ceo' },
        }),
      })
      setTestResult('Sent — check Telegram')
    } catch (err) {
      setTestResult(`Failed: ${(err as Error).message}`)
    } finally {
      setTestingSend(false)
    }
  }

  const quietHours = settings.get<{ start?: string; end?: string } | null>('quiet_hours_json', null)
  const criticalOverride = settings.get('quiet_hours_critical_override', true)

  return (
    <div className="space-y-6">
      <SettingSection title="Telegram">
        <SettingRow
          label="Telegram chat ID"
          description="Your Telegram user or group chat ID. Dex sends notifications and approval requests here via the OC CLI."
          fullWidth
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={settings.get('telegram_chat_id', '') as string}
              onChange={e => settings.set('telegram_chat_id', e.target.value)}
              placeholder="e.g. 6869966788"
              className="flex-1 min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={handleTestTelegram}
              disabled={testingSend || !settings.get('telegram_chat_id')}
              title="Send a test message to Telegram"
            >
              {testingSend ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1" />}
              Test
            </Button>
            {testResult && (
              <span className={`text-xs shrink-0 ${testResult.startsWith('Failed') ? 'text-accent-red' : 'text-accent-green'}`}>
                {testResult}
              </span>
            )}
          </div>
        </SettingRow>

        <SettingRow
          label="PS public URL"
          description="Base URL for deep-link buttons in Telegram messages. Should be your Tailscale or public URL that resolves to Project Studio."
        >
          <input
            type="text"
            value={settings.get('ps_public_url', '') as string}
            onChange={e => settings.set('ps_public_url', e.target.value)}
            placeholder="https://your-hostname:9090"
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary"
          />
        </SettingRow>
      </SettingSection>

      <SettingSection title="Daily digest">
        <SettingRow
          label="Digest time"
          description="When Dex sends the daily summary to Telegram. Shows overnight completions, failures, budget status, and pending approvals."
        >
          <input
            type="time"
            value={settings.get('daily_digest_time', '07:00') as string}
            onChange={e => settings.set('daily_digest_time', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          />
        </SettingRow>

        <SettingRow
          label="Digest timezone"
          description="Timezone used for the daily digest schedule. Should match your waking hours."
        >
          <select
            value={settings.get('daily_digest_timezone', 'Australia/Brisbane') as string}
            onChange={e => settings.set('daily_digest_timezone', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            <option value="Australia/Brisbane">Australia/Brisbane</option>
            <option value="Australia/Sydney">Australia/Sydney</option>
            <option value="UTC">UTC</option>
          </select>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Quiet hours">
        <SettingRow
          label="Quiet hours"
          description="During quiet hours, only critical notifications are sent to Telegram. App notifications still appear but don't push."
          fullWidth
        >
          <div className="flex items-center gap-3">
            <input
              type="time"
              value={quietHours?.start ?? '22:00'}
              onChange={e => settings.set('quiet_hours_json', { ...quietHours, start: e.target.value })}
              className="min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary">to</span>
            <input
              type="time"
              value={quietHours?.end ?? '07:00'}
              onChange={e => settings.set('quiet_hours_json', { ...quietHours, end: e.target.value })}
              className="min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary ml-2">or</span>
            <button
              type="button"
              onClick={() => settings.set('quiet_hours_json', null)}
              className="text-xs text-accent-cyan hover:text-accent-cyan/80"
            >
              Disable
            </button>
          </div>
        </SettingRow>

        <SettingRow
          label="Critical override"
          description="When enabled, critical notifications (budget breach, hard escalation) bypass quiet hours and still push to Telegram."
        >
          <ToggleSwitch
            enabled={criticalOverride as boolean}
            onToggle={() => settings.set('quiet_hours_critical_override', !criticalOverride)}
            label="Critical notifications bypass quiet hours"
          />
        </SettingRow>
      </SettingSection>

      <SettingSection title="Polling & bundling">
        <SettingRow
          label="Unread count poll"
          description="How often the bell icon checks for new notifications. Lower values mean faster badge updates."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={300}
              value={settings.get('notification_poll_unread_sec', 5)}
              onChange={e => settings.set('notification_poll_unread_sec', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">sec</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Full list poll"
          description="How often the notification center refreshes its full list. More frequent means more current data but slightly more network usage."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={5}
              max={600}
              value={settings.get('notification_poll_full_sec', 30)}
              onChange={e => settings.set('notification_poll_full_sec', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">sec</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Bundle window"
          description="Notifications arriving within this window are grouped into a single alert. Prevents notification fatigue during burst activity."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={60}
              value={settings.get('notification_bundle_window_min', 5)}
              onChange={e => settings.set('notification_bundle_window_min', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">min</span>
          </div>
        </SettingRow>
      </SettingSection>

      {/* Per-event channel routing */}
      <EventRoutingTable />
    </div>
  )
}

/** Per-event-type channel routing table — shows which channels fire per event. */
function EventRoutingTable() {
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: ['dex-notification-routing'],
    queryFn: () => fetchJson<{ preferences: EventPref[] }>('/dex/notification-routing'),
  })
  const prefs = data?.preferences ?? []

  const getChannels = (eventType: string): Record<string, boolean> => {
    const pref = prefs.find(p => p.event_type === eventType)
    if (pref) {
      try { return JSON.parse(pref.channels_json) } catch { return {} }
    }
    return {} // No override — uses dispatcher defaults
  }

  const getMuted = (eventType: string): boolean => {
    const pref = prefs.find(p => p.event_type === eventType)
    return !!pref?.muted
  }

  const upsertPref = async (eventType: string, channels: Record<string, boolean>, muted: boolean) => {
    try {
      await fetchJson(`/dex/notification-routing/${eventType}`, {
        method: 'PUT',
        body: JSON.stringify({ channels_json: channels, muted }),
      })
    } catch (err) {
      console.error('[NotificationsTab] Failed to update event routing:', err)
    }
  }

  const toggleChannel = async (eventType: string, channel: string) => {
    const current = getChannels(eventType)
    const updated = { ...current, [channel]: !current[channel] }
    await upsertPref(eventType, updated, getMuted(eventType))
    queryClient.invalidateQueries({ queryKey: ['dex-notification-routing'] })
  }

  const toggleMute = async (eventType: string) => {
    await upsertPref(eventType, getChannels(eventType), !getMuted(eventType))
    queryClient.invalidateQueries({ queryKey: ['dex-notification-routing'] })
  }

  const applyCeoCompact = async () => {
    // Mute the noisy events, leave decision-surface events untouched.
    for (const key of CEO_COMPACT_MUTED) {
      await upsertPref(key, getChannels(key), true)
    }
    queryClient.invalidateQueries({ queryKey: ['dex-notification-routing'] })
  }

  const clearAllMutes = async () => {
    for (const evt of EVENT_TYPES) {
      if (getMuted(evt.key)) await upsertPref(evt.key, getChannels(evt.key), false)
    }
    queryClient.invalidateQueries({ queryKey: ['dex-notification-routing'] })
  }

  // Group events by category
  const categories = [...new Set(EVENT_TYPES.map(e => e.category))]

  return (
    <SettingSection title="Per-event channel routing">
      <div className="py-3">
        <p className="text-xs text-text-tertiary mb-3">
          Override which channels fire for each event type. Empty cells use the dispatcher&apos;s defaults.
          Most events only need app notifications — enable Telegram for the ones you want pushed to your phone.
          Muting an event stops it reaching any channel (app, Telegram, chat).
        </p>

        <div className="flex items-center gap-2 mb-3">
          <Button variant="secondary" size="sm" onClick={applyCeoCompact} title="Mute routine task/plan chatter — keep only plans, completions, decisions, budget, escalations">
            Apply &ldquo;CEO compact&rdquo; preset
          </Button>
          <Button variant="secondary" size="sm" onClick={clearAllMutes} title="Unmute every event so all notifications fire again">
            Clear all mutes
          </Button>
        </div>

        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-bg-tertiary border-b border-border">
                <th className="px-3 py-2 text-left text-text-tertiary font-medium">Event</th>
                <th className="px-3 py-2 text-center text-text-tertiary font-medium w-14">App</th>
                <th className="px-3 py-2 text-center text-text-tertiary font-medium w-14">TG</th>
                <th className="px-3 py-2 text-center text-text-tertiary font-medium w-14">Chat</th>
                <th className="px-3 py-2 text-center text-text-tertiary font-medium w-14">Mute</th>
              </tr>
            </thead>
            <tbody>
              {categories.map(cat => (
                <EventCategoryGroup
                  key={cat}
                  category={cat}
                  events={EVENT_TYPES.filter(e => e.category === cat)}
                  getChannels={getChannels}
                  getMuted={getMuted}
                  onToggle={toggleChannel}
                  onToggleMute={toggleMute}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </SettingSection>
  )
}

/** Category group within the event routing table. */
function EventCategoryGroup({ category, events, getChannels, getMuted, onToggle, onToggleMute }: {
  category: string
  events: typeof EVENT_TYPES
  getChannels: (eventType: string) => Record<string, boolean>
  getMuted: (eventType: string) => boolean
  onToggle: (eventType: string, channel: string) => void
  onToggleMute: (eventType: string) => void
}) {
  return (
    <>
      <tr className="bg-bg-secondary/50">
        <td colSpan={5} className="px-3 py-1.5 text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">
          {category}
        </td>
      </tr>
      {events.map(evt => {
        const ch = getChannels(evt.key)
        const muted = getMuted(evt.key)
        return (
          <tr key={evt.key} className={cn('border-t border-border/30 hover:bg-bg-tertiary/30 transition-colors', muted && 'opacity-60')}>
            <td className="px-3 py-1.5 text-text-secondary">{evt.label}</td>
            {['app', 'telegram', 'chat'].map(channel => (
              <td key={channel} className="px-3 py-1.5 text-center">
                <ToggleSwitch
                  enabled={ch[channel] ?? false}
                  onToggle={() => onToggle(evt.key, channel)}
                  label={`${evt.label} → ${channel}`}
                />
              </td>
            ))}
            <td className="px-3 py-1.5 text-center">
              <ToggleSwitch
                enabled={muted}
                onToggle={() => onToggleMute(evt.key)}
                label={`${evt.label} muted`}
              />
            </td>
          </tr>
        )
      })}
    </>
  )
}
