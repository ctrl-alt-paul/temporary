/**
 * Budget settings tab — spend caps, threshold percentages, bootstrap period.
 * Displays existing budget gates and allows editing thresholds.
 * Spec: docs/dex/05-safety-and-budget.md, docs/dex/10c-settings-page.md
 * @module features/dex/settings/BudgetTab
 */
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

export function BudgetTab({ settings }: Props) {
  return (
    <div className="space-y-6">
      <SettingSection title="Threshold percentages">
        <SettingRow
          label="Warn threshold"
          description="Dex shows an amber warning in the pulse strip when any budget gate reaches this percentage. A notification is sent but work continues."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={100}
              value={settings.get('budget_warn_pct', 70)}
              onChange={e => settings.set('budget_warn_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">%</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Throttle threshold"
          description="Dex starts downgrading sub-agents to cheaper tiers when spend reaches this percentage. Quality may decrease but work continues at reduced cost."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={100}
              value={settings.get('budget_throttle_pct', 85)}
              onChange={e => settings.set('budget_throttle_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">%</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Stop threshold"
          description="Dex halts all autonomous work when spend reaches this percentage. Requires your approval to continue. This is the safety ceiling."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={100}
              value={settings.get('budget_stop_pct', 95)}
              onChange={e => settings.set('budget_stop_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">%</span>
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Bootstrap & forecasting">
        <SettingRow
          label="Bootstrap grace period"
          description="When a new budget gate is created, Dex waits this many days before enforcing it — giving enough time to collect baseline spend data for accurate forecasting."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={90}
              value={settings.get('budget_gate_bootstrap_days', 7)}
              onChange={e => settings.set('budget_gate_bootstrap_days', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">days</span>
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Stale credits scaling">
        <SettingRow
          label="Moderate scaling threshold"
          description="After this many minutes without a fresh credits snapshot, cost estimates become less reliable. Dex adds a safety margin to forecasts."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={1440}
              value={settings.get('stale_credits_scale_30m', 30)}
              onChange={e => settings.set('stale_credits_scale_30m', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>

        <SettingRow
          label="High scaling threshold"
          description="After this many minutes without fresh data, Dex applies aggressive safety margins to all budget calculations. This prevents runaway spend when snapshots fail."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={1440}
              value={settings.get('stale_credits_scale_2h', 120)}
              onChange={e => settings.set('stale_credits_scale_2h', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>
      </SettingSection>
    </div>
  )
}
