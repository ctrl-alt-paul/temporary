/**
 * Personality settings tab — tone, verbosity, and proactiveness controls.
 * These shape how Dex communicates in chat and notifications.
 * @module features/dex/settings/PersonalityTab
 */
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

export function PersonalityTab({ settings }: Props) {
  return (
    <div className="space-y-6">
      <SettingSection title="Communication style">
        <SettingRow
          label="Tone"
          description="How Dex speaks to you. Formal is concise and professional. Casual is friendly and direct. Neutral sits in between."
        >
          <select
            value={settings.get('personality_tone', 'neutral')}
            onChange={e => settings.set('personality_tone', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            <option value="formal">Formal</option>
            <option value="neutral">Neutral</option>
            <option value="casual">Casual</option>
          </select>
        </SettingRow>

        <SettingRow
          label="Verbosity"
          description="How much detail Dex includes in responses. Terse gives you just the facts. Detailed includes context, reasoning, and recommendations."
        >
          <select
            value={settings.get('personality_verbosity', 'normal')}
            onChange={e => settings.set('personality_verbosity', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            <option value="terse">Terse</option>
            <option value="normal">Normal</option>
            <option value="detailed">Detailed</option>
          </select>
        </SettingRow>

        <SettingRow
          label="Proactive level"
          description="How often Dex reaches out unprompted. Quiet means Dex only speaks when spoken to. Chatty means Dex shares observations, suggestions, and status updates proactively."
        >
          <select
            value={settings.get('personality_proactive', 'normal')}
            onChange={e => settings.set('personality_proactive', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            <option value="quiet">Quiet</option>
            <option value="normal">Normal</option>
            <option value="chatty">Chatty</option>
          </select>
        </SettingRow>
      </SettingSection>
    </div>
  )
}
