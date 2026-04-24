/**
 * Heartbeat settings tab — monitoring interval configuration.
 * Controls how frequently Dex checks for events, stalled tasks, and monitors.
 * @module features/dex/settings/HeartbeatTab
 */
import { useState } from 'react'
import { Play, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui'
import { SettingRow, SettingSection } from './SettingRow'
import { invokeTool } from '@/services/DexHqService'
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
          label="Orphan reconcile — supervised cooldown"
          description="After Dex proposes a completion plan for a supervised project's orphan tasks, wait this many minutes before proposing again. Scoped to Dex's own proposals — CEO-driven proposals don't reset the cooldown."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={1440}
              value={settings.get('orphan_reconcile_supervised_cooldown_min', 60)}
              onChange={e => settings.set('orphan_reconcile_supervised_cooldown_min', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Orphan reconcile — resurface interval"
          description="When a project has persistent orphan tasks CEO hasn't acted on yet, re-surface the notification every N hours so they don't decay into silence. Fresh orphans always notify immediately regardless."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={168}
              value={settings.get('orphan_reconcile_resurface_h', 24)}
              onChange={e => settings.set('orphan_reconcile_resurface_h', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">hours</span>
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

      <DiagnosticsSection settings={settings} />
    </div>
  )
}

// ─── Diagnostics — slice 6.5 ──────────────────────────────────────────────

function DiagnosticsSection({ settings }: { settings: DexSettingsState }) {
  const [running, setRunning] = useState(false)
  const [lastRun, setLastRun] = useState<{ runId: string; projectId?: string; ok: boolean; error?: string } | null>(null)

  const handleRunSmoke = async () => {
    if (!confirm('Run the end-to-end smoke harness? This creates a throwaway project, makes real LLM calls (~20–60 min, up to ~$10), and writes a report to the smoke project\'s docs/smoke-reports/.')) {
      return
    }
    setRunning(true)
    try {
      const result = await invokeTool('run_e2e_smoke', {}, {})
      const output = (result?.output ?? {}) as { runId?: string; projectId?: string; ok?: boolean; error?: string }
      setLastRun({
        runId: output.runId ?? 'unknown',
        projectId: output.projectId,
        ok: result?.ok !== false && output.ok !== false,
        error: output.error ?? result?.error,
      })
    } catch (err) {
      setLastRun({ runId: 'failed', ok: false, error: (err as Error).message })
    } finally {
      setRunning(false)
    }
  }

  return (
    <>
      <SettingSection title="Diagnostics — end-to-end smoke (slice 6.5)">
        <div className="py-3 space-y-3">
          <p className="text-xs text-text-tertiary leading-relaxed">
            The smoke harness creates a throwaway Weather Widget project and drives it through the full pipeline with real LLM calls.
            Keeps the project + folder after the run so you can inspect the outcome. Report lands in the smoke project's <code className="text-[10px]">docs/smoke-reports/</code>.
          </p>
          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              size="sm"
              onClick={handleRunSmoke}
              disabled={running}
              className="gap-1.5"
            >
              {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              {running ? 'Starting…' : 'Run end-to-end smoke test'}
            </Button>
            {lastRun && (
              <span className={`text-xs ${lastRun.ok ? 'text-accent-green' : 'text-accent-red'}`}>
                {lastRun.ok
                  ? `Started run ${lastRun.runId.slice(0, 8)}… — see Dex HQ chat for the summary when it completes.`
                  : `Failed: ${lastRun.error || 'unknown error'}`}
              </span>
            )}
          </div>
        </div>

        <SettingRow
          label="Cost cap per run"
          description="Hard dollar ceiling. Harness aborts when the cumulative cost of specialist attempts for the smoke project exceeds this number."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={100}
              value={settings.get('e2e_smoke_max_cost_usd', 10)}
              onChange={e => settings.set('e2e_smoke_max_cost_usd', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">$ USD</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Total runtime cap"
          description="Abort if the run exceeds this many minutes, regardless of progress. Protects against stuck-forever runs bleeding money."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={5}
              max={360}
              value={settings.get('e2e_smoke_max_wait_min', 90)}
              onChange={e => settings.set('e2e_smoke_max_wait_min', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Per-event stuck timeout"
          description="If the harness is waiting for an expected event (deliverable review, gate advance, review offer) and it doesn't fire within this window, the run aborts as 'stuck'."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={60}
              value={settings.get('e2e_smoke_per_event_timeout_min', 10)}
              onChange={e => settings.set('e2e_smoke_per_event_timeout_min', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">minutes</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Event poll interval"
          description="How often the harness's state machine polls audit_log for progress. Lower = more responsive, higher = less load."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={60}
              value={settings.get('e2e_smoke_event_poll_sec', 3)}
              onChange={e => settings.set('e2e_smoke_event_poll_sec', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">seconds</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Harness engine pin"
          description="Engine pinned on every task in the smoke project. Overrides the tier resolver and scheduler — every task dispatches to this engine. Leave blank to fall back to normal tier resolution."
        >
          <input
            type="text"
            value={settings.get('e2e_smoke_engine', 'openclaw')}
            onChange={e => settings.set('e2e_smoke_engine', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            placeholder="openclaw"
          />
        </SettingRow>

        <SettingRow
          label="Harness model pin"
          description="Model pinned on every smoke task. Paired with the engine above. For codex CLI, use a model the CLI accepts (e.g. gpt-5.4)."
        >
          <input
            type="text"
            value={settings.get('e2e_smoke_model', 'gpt-5.4')}
            onChange={e => settings.set('e2e_smoke_model', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            placeholder="gpt-5.4"
          />
        </SettingRow>
      </SettingSection>
    </>
  )
}
