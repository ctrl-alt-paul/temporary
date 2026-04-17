/**
 * General settings tab — default autonomy mode, concurrency cap, timezone,
 * session summarisation threshold.
 * @module features/dex/settings/GeneralTab
 */
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

export function GeneralTab({ settings }: Props) {
  return (
    <div className="space-y-6">
      <SettingSection title="Autonomy">
        <SettingRow
          label="Default autonomy mode"
          description="New projects start in this mode. Manual means Dex recommends but you act. Supervised means Dex acts within your allowlist. Autonomous gives Dex full freedom within budget."
        >
          <select
            value={settings.get('default_autonomy_mode', 'manual')}
            onChange={e => settings.set('default_autonomy_mode', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            <option value="manual">Manual</option>
            <option value="supervised">Supervised</option>
            <option value="autonomous">Autonomous</option>
            <option value="continuous">Continuous</option>
          </select>
        </SettingRow>

        <SettingRow
          label="Global concurrency cap"
          description="Maximum number of sub-agent tasks running simultaneously across all projects. Higher values mean faster throughput but more API spend."
        >
          <input
            type="number"
            min={1}
            max={20}
            value={settings.get('global_concurrency_cap', 2)}
            onChange={e => settings.set('global_concurrency_cap', Number(e.target.value))}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          />
        </SettingRow>
      </SettingSection>

      <SettingSection title="Regional">
        <SettingRow
          label="Default timezone"
          description="Used for scheduling, daily digest time, and quiet hours. All timestamps in Dex HQ use this timezone."
        >
          <select
            value={settings.get('default_timezone', 'Australia/Brisbane')}
            onChange={e => settings.set('default_timezone', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            <option value="Australia/Brisbane">Australia/Brisbane (AEST)</option>
            <option value="Australia/Sydney">Australia/Sydney (AEST/AEDT)</option>
            <option value="Australia/Melbourne">Australia/Melbourne (AEST/AEDT)</option>
            <option value="Australia/Perth">Australia/Perth (AWST)</option>
            <option value="Pacific/Auckland">New Zealand (NZST)</option>
            <option value="Asia/Tokyo">Tokyo (JST)</option>
            <option value="Asia/Singapore">Singapore (SGT)</option>
            <option value="Europe/London">London (GMT/BST)</option>
            <option value="America/New_York">New York (EST/EDT)</option>
            <option value="America/Los_Angeles">Los Angeles (PST/PDT)</option>
            <option value="UTC">UTC</option>
          </select>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Context">
        <SettingRow
          label="Session summarisation threshold"
          description="When a chat session exceeds this many tokens, older messages are summarised and rolled off to keep context lean. Lower values save cost; higher values preserve more conversation detail."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1000}
              max={200000}
              step={1000}
              value={settings.get('session_summarisation_threshold', 10000)}
              onChange={e => settings.set('session_summarisation_threshold', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">tokens</span>
          </div>
        </SettingRow>
      </SettingSection>
    </div>
  )
}
