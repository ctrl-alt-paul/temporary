/**
 * Escalation routing tab — per-severity channel configuration.
 * Controls which channels fire for hard/soft/info escalations.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §5
 * @module features/dex/settings/EscalationTab
 */
import { SettingSection } from './SettingRow'
import { ToggleSwitch } from '@/components/ui'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

type EscalationRouting = Record<string, string[]>

const CHANNELS = ['pulse', 'approval', 'telegram', 'chat', 'activity'] as const
const CHANNEL_LABELS: Record<string, { label: string; description: string }> = {
  pulse: { label: 'Pulse strip', description: 'Badge count in the Dex HQ header' },
  approval: { label: 'Approvals queue', description: 'Actionable item in the canvas Approvals tab' },
  telegram: { label: 'Telegram', description: 'Push notification to your Telegram' },
  chat: { label: 'Chat message', description: 'Inline message in Dex HQ chat' },
  activity: { label: 'Activity feed', description: 'Entry in the canvas Activity tab' },
}

const SEVERITY_LEVELS = [
  {
    key: 'hard',
    label: 'Hard escalation',
    description: 'Task failed twice, budget breach, errors needing judgment, new project creation. These demand immediate attention.',
    color: 'text-accent-red',
  },
  {
    key: 'soft',
    label: 'Soft approval',
    description: 'Plan apply requests, minor config changes. Important but not urgent — can wait for your next check-in.',
    color: 'text-accent-amber',
  },
  {
    key: 'info',
    label: 'Information only',
    description: 'Heartbeat reports, completed work notifications. No action needed — just keeping you in the loop.',
    color: 'text-accent-cyan',
  },
] as const

export function EscalationTab({ settings }: Props) {
  const routing = settings.get<EscalationRouting>('escalation_routing', {
    hard: ['pulse', 'approval', 'telegram', 'chat'],
    soft: ['pulse', 'approval'],
    info: ['activity'],
  })

  const toggleChannel = async (severity: string, channel: string) => {
    const current = routing[severity] ?? []
    const next = current.includes(channel)
      ? current.filter(c => c !== channel)
      : [...current, channel]
    try {
      await settings.set('escalation_routing', { ...routing, [severity]: next })
    } catch (err) {
      console.error('[EscalationTab] Failed to update routing:', err)
    }
  }

  return (
    <div className="space-y-6">
      {SEVERITY_LEVELS.map(level => (
        <SettingSection key={level.key} title="">
          <div className="py-3">
            <div className="mb-3">
              <p className={`text-sm font-semibold ${level.color}`}>{level.label}</p>
              <p className="text-xs text-text-tertiary mt-0.5 leading-relaxed">{level.description}</p>
            </div>
            <div className="space-y-2.5">
              {CHANNELS.map(channel => {
                const enabled = (routing[level.key] ?? []).includes(channel)
                const info = CHANNEL_LABELS[channel]
                return (
                  <div key={channel} className="flex items-center justify-between gap-4 py-1">
                    <div>
                      <p className="text-xs font-medium text-text-primary">{info.label}</p>
                      <p className="text-[10px] text-text-tertiary">{info.description}</p>
                    </div>
                    <ToggleSwitch
                      enabled={enabled}
                      onToggle={() => toggleChannel(level.key, channel)}
                      label={`${level.label} → ${info.label}`}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        </SettingSection>
      ))}
    </div>
  )
}
