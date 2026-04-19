/**
 * Heartbeat settings tab — monitoring interval configuration.
 * Controls how frequently Dex checks for events, stalled tasks, and monitors.
 * @module features/dex/settings/HeartbeatTab
 */
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

export function HeartbeatTab({ settings }: Props) {
  return (
    <div className="space-y-6">
      <SettingSection title="Polling intervals">
        <SettingRow
          label="Event poll interval"
          description="How often Dex checks audit_log for new events (task completions, failures, gate changes). Lower values mean faster reactions but slightly more CPU."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={300}
              value={settings.get('heartbeat_event_poll_sec', 5)}
              onChange={e => settings.set('heartbeat_event_poll_sec', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">seconds</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Stall scan interval"
          description="How often Dex checks for tasks that appear stuck — no status change or output for this many minutes. Stalled tasks trigger an alert."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={5}
              max={1440}
              value={settings.get('heartbeat_stall_scan_min', 60)}
              onChange={e => settings.set('heartbeat_stall_scan_min', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Monitor reconcile interval"
          description="How often Dex ensures every active project has the correct system monitors (task failure, stall detection, gate readiness). Also runs on boot."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={60}
              value={settings.get('heartbeat_reconcile_min', 5)}
              onChange={e => settings.set('heartbeat_reconcile_min', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Credits snapshot cadence"
          description="How often Dex captures a credits snapshot for spend tracking and budget forecasting. Lower values give more granular cost data."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={60}
              value={settings.get('credits_snapshot_cadence_min', 5)}
              onChange={e => settings.set('credits_snapshot_cadence_min', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Autonomous reviews">
        <SettingRow
          label="Project review cadence"
          description="Every N days, Dex auto-reviews your recently-maintained projects and files proposals for improvements. 0 disables the autonomous cadence — manual 'review project X' always works."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={365}
              value={settings.get('auto_review_cadence_days', 0)}
              onChange={e => settings.set('auto_review_cadence_days', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">days (0 = off)</span>
          </div>
        </SettingRow>

        <SettingRow
          label="PS audit cadence"
          description="Every N days, Dex audits Project Studio itself (playbooks, prompts, validators, recent failure patterns) and files ps_improvement proposals. 0 disables."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={365}
              value={settings.get('auto_ps_audit_cadence_days', 7)}
              onChange={e => settings.set('auto_ps_audit_cadence_days', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">days (0 = off)</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Completion review offer window"
          description="When a project reaches maintain, Dex posts a 'Want me to review?' offer alongside the completion report. If you reply 'yes' within this window, Dex runs a project review. Stale offers are ignored."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={720}
              value={settings.get('completion_review_expiry_hours', 24)}
              onChange={e => settings.set('completion_review_expiry_hours', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">hours</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Completion / cadence review dedup"
          description="If an autonomous cadence review ran for a project within this window, skip the completion-offer on that project's next completion to avoid double-reviewing. 0 disables dedup — Dex always offers."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={720}
              value={settings.get('completion_review_cadence_dedup_hours', 0)}
              onChange={e => settings.set('completion_review_cadence_dedup_hours', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">hours (0 = off)</span>
          </div>
        </SettingRow>
      </SettingSection>
    </div>
  )
}
