/**
 * Notifications settings tab — Telegram config, digest, polling cadences,
 * quiet hours, bundling. Manages dex_settings keys + notification_preferences.
 * Spec: docs/dex/06-notifications-rebuild.md, docs/dex/10c-settings-page.md
 * @module features/dex/settings/NotificationsTab
 */
import { useState } from 'react'
import { Button, ToggleSwitch } from '@/components/ui'
import { Send, Loader2 } from 'lucide-react'
import { fetchJson } from '@/services/apiClient'
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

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
    </div>
  )
}
