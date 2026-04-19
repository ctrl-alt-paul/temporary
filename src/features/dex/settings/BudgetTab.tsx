/**
 * Budget settings tab — budget gates CRUD table, threshold percentages,
 * bootstrap period, stale credits scaling.
 * Spec: docs/dex/05-safety-and-budget.md, docs/dex/10c-settings-page.md
 * @module features/dex/settings/BudgetTab
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { Button, ToggleSwitch } from '@/components/ui'
import { fetchJson } from '@/services/apiClient'
import { invokeTool } from '@/services/DexHqService'
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

interface BudgetGate {
  id: string
  scope: string
  project_id: string | null
  dimension: string
  period: string
  provider: string | null
  window_label: string | null
  limit_value: number
  warn_pct: number
  throttle_pct: number
  stop_pct: number
  enabled: number
}

export function BudgetTab({ settings }: Props) {
  const queryClient = useQueryClient()
  const [editingGate, setEditingGate] = useState<BudgetGate | null>(null)
  const [showAdd, setShowAdd] = useState(false)

  const { data: gatesData } = useQuery({
    queryKey: ['dex-budget-gates'],
    queryFn: () => fetchJson<{ gates: BudgetGate[] }>('/dex/read/budget-gates'),
  })
  const gates = gatesData?.gates ?? []

  const handleDeleteGate = async (id: string) => {
    if (!confirm('Delete this budget gate?')) return
    try {
      await invokeTool('delete_budget_gate', { id })
      queryClient.invalidateQueries({ queryKey: ['dex-budget-gates'] })
    } catch (err) {
      console.error('[BudgetTab] Delete gate failed:', err)
    }
  }

  const handleToggleGate = async (gate: BudgetGate) => {
    try {
      await invokeTool('set_budget_gate', {
        id: gate.id,
        scope: gate.scope,
        project_id: gate.project_id,
        dimension: gate.dimension,
        period: gate.period,
        limit_value: gate.limit_value,
        enabled: !gate.enabled,
      })
      queryClient.invalidateQueries({ queryKey: ['dex-budget-gates'] })
    } catch (err) {
      console.error('[BudgetTab] Toggle gate failed:', err)
    }
  }

  const handleSaveGate = async (gate: Partial<BudgetGate>) => {
    try {
      await invokeTool('set_budget_gate', {
        id: editingGate?.id,
        scope: gate.scope || 'global',
        project_id: gate.project_id || null,
        dimension: gate.dimension || 'dollar',
        period: gate.period || 'month',
        limit_value: gate.limit_value || 10,
        warn_pct: gate.warn_pct || 70,
        throttle_pct: gate.throttle_pct || 85,
        stop_pct: gate.stop_pct || 95,
        enabled: true,
      })
      queryClient.invalidateQueries({ queryKey: ['dex-budget-gates'] })
      setEditingGate(null)
      setShowAdd(false)
    } catch (err) {
      console.error('[BudgetTab] Save gate failed:', err)
    }
  }

  return (
    <div className="space-y-6">
      {/* Budget gates table */}
      <SettingSection title="Budget gates">
        <div className="py-3">
          <p className="text-xs text-text-tertiary mb-3">
            Budget gates set spend limits. When a gate&apos;s threshold is reached, Dex throttles or stops work.
            Gates cascade: global → project → task-level.
          </p>

          {gates.length > 0 ? (
            <div className="border border-border rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-bg-tertiary border-b border-border">
                    <th className="px-3 py-2 text-left text-text-tertiary font-medium">Scope</th>
                    <th className="px-3 py-2 text-left text-text-tertiary font-medium">Period</th>
                    <th className="px-3 py-2 text-right text-text-tertiary font-medium">Limit</th>
                    <th className="px-3 py-2 text-center text-text-tertiary font-medium">W/T/S %</th>
                    <th className="px-3 py-2 text-center text-text-tertiary font-medium">Active</th>
                    <th className="px-3 py-2 w-16" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {gates.map(gate => (
                    <tr key={gate.id} className="hover:bg-bg-tertiary/30 transition-colors">
                      <td className="px-3 py-2 text-text-primary font-medium">
                        {gate.scope}{gate.project_id ? ` (project)` : ''}
                      </td>
                      <td className="px-3 py-2 text-text-secondary">{gate.period}</td>
                      <td className="px-3 py-2 text-right text-text-primary font-mono">
                        ${gate.limit_value.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-center text-text-tertiary">
                        {gate.warn_pct}/{gate.throttle_pct}/{gate.stop_pct}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <ToggleSwitch
                          enabled={!!gate.enabled}
                          onToggle={() => handleToggleGate(gate)}
                          label={`Toggle gate ${gate.id}`}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1 justify-end">
                          <button
                            type="button"
                            onClick={() => setEditingGate(gate)}
                            className="p-1 rounded text-text-tertiary hover:text-text-primary transition-colors"
                            title="Edit"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGate(gate.id)}
                            className="p-1 rounded text-text-tertiary hover:text-accent-red transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs text-text-tertiary py-4 text-center border border-border/50 rounded-lg">
              No budget gates configured. Add one to start tracking spend.
            </div>
          )}

          <Button
            variant="secondary"
            size="sm"
            onClick={() => { setEditingGate(null); setShowAdd(true) }}
            className="mt-3"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            Add gate
          </Button>

          {/* Inline gate editor */}
          {(showAdd || editingGate) && (
            <GateEditor
              gate={editingGate}
              onSave={handleSaveGate}
              onCancel={() => { setEditingGate(null); setShowAdd(false) }}
            />
          )}
        </div>
      </SettingSection>

      <SettingSection title="Default threshold percentages">
        <SettingRow
          label="Warn"
          description="Amber warning — work continues."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={100}
              value={settings.get('budget_warn_pct', 70)}
              onChange={e => settings.set('budget_warn_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">%</span>
          </div>
        </SettingRow>
        <SettingRow
          label="Throttle"
          description="Downgrade to cheaper tiers — work continues at reduced quality."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={100}
              value={settings.get('budget_throttle_pct', 85)}
              onChange={e => settings.set('budget_throttle_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">%</span>
          </div>
        </SettingRow>
        <SettingRow
          label="Stop"
          description="Halt all autonomous work — requires your approval to continue."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={100}
              value={settings.get('budget_stop_pct', 95)}
              onChange={e => settings.set('budget_stop_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">%</span>
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Credits & forecasting">
        <SettingRow
          label="Healthy threshold"
          description="Above this % remaining, Dex feels no credits pressure."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={100}
              value={settings.get('credits_healthy_pct', 10)}
              onChange={e => settings.set('credits_healthy_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">% remaining</span>
          </div>
        </SettingRow>
        <SettingRow
          label="Warn threshold"
          description="Below this % remaining, the tier resolver prefers fallback providers."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={100}
              value={settings.get('credits_warn_pct', 5)}
              onChange={e => settings.set('credits_warn_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">% remaining</span>
          </div>
        </SettingRow>
        <SettingRow
          label="Pause threshold"
          description="Below this % remaining, Dex pauses dispatch for that provider."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={100}
              value={settings.get('credits_pause_pct', 1)}
              onChange={e => settings.set('credits_pause_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">% remaining</span>
          </div>
        </SettingRow>
        <SettingRow
          label="Plan risk threshold"
          description="When drafting a scheduled plan, flag any task whose provider is forecast to be at or above this utilization % at its scheduled time. 85 = flag when ≤15% remaining."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={100}
              value={settings.get('credits_plan_risk_pct', 85)}
              onChange={e => settings.set('credits_plan_risk_pct', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">% utilization</span>
          </div>
        </SettingRow>
        <SettingRow
          label="Snapshot retention"
          description="Days to keep raw 5-min credits snapshots. Older rows are summarised into a daily rollup and then deleted."
        >
          <div className="flex items-center gap-2">
            <input type="number" min={0} max={365}
              value={settings.get('credits_snapshot_retention_days', 90)}
              onChange={e => settings.set('credits_snapshot_retention_days', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">days</span>
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Bootstrap & forecasting">
        <SettingRow label="Bootstrap grace period" description="Days before a new gate starts enforcing.">
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={90}
              value={settings.get('budget_gate_bootstrap_days', 7)}
              onChange={e => settings.set('budget_gate_bootstrap_days', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">days</span>
          </div>
        </SettingRow>
        <SettingRow label="Stale data — moderate margin" description="Minutes without snapshot before adding safety margin.">
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={1440}
              value={settings.get('stale_credits_scale_30m', 30)}
              onChange={e => settings.set('stale_credits_scale_30m', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">min</span>
          </div>
        </SettingRow>
        <SettingRow label="Stale data — aggressive margin" description="Minutes without snapshot before applying maximum safety margins.">
          <div className="flex items-center gap-2">
            <input type="number" min={1} max={1440}
              value={settings.get('stale_credits_scale_2h', 120)}
              onChange={e => settings.set('stale_credits_scale_2h', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary" />
            <span className="text-xs text-text-tertiary shrink-0">min</span>
          </div>
        </SettingRow>
      </SettingSection>
    </div>
  )
}

/** Inline form for adding/editing a budget gate. */
function GateEditor({ gate, onSave, onCancel }: {
  gate: BudgetGate | null
  onSave: (g: Partial<BudgetGate>) => void
  onCancel: () => void
}) {
  const [scope, setScope] = useState(gate?.scope || 'global')
  const [period, setPeriod] = useState(gate?.period || 'month')
  const [limit, setLimit] = useState(gate?.limit_value || 10)
  const [warnPct, setWarnPct] = useState(gate?.warn_pct || 70)
  const [throttlePct, setThrottlePct] = useState(gate?.throttle_pct || 85)
  const [stopPct, setStopPct] = useState(gate?.stop_pct || 95)

  return (
    <div className="mt-3 p-3 border border-accent-cyan/30 rounded-lg bg-bg-tertiary/50 space-y-3">
      <p className="text-xs font-medium text-text-primary">{gate ? 'Edit gate' : 'New budget gate'}</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] text-text-tertiary">Scope</label>
          <select value={scope} onChange={e => setScope(e.target.value)}
            className="w-full min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary mt-0.5">
            <option value="global">Global</option>
            <option value="project">Project</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] text-text-tertiary">Period</label>
          <select value={period} onChange={e => setPeriod(e.target.value)}
            className="w-full min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary mt-0.5">
            <option value="day">Daily</option>
            <option value="week">Weekly</option>
            <option value="month">Monthly</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] text-text-tertiary">Limit ($)</label>
          <input type="number" min={0.01} step={0.01} value={limit} onChange={e => setLimit(Number(e.target.value))}
            className="w-full min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary mt-0.5" />
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <label className="text-[10px] text-text-tertiary">W%</label>
            <input type="number" min={1} max={100} value={warnPct} onChange={e => setWarnPct(Number(e.target.value))}
              className="w-full min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary mt-0.5" />
          </div>
          <div className="flex-1">
            <label className="text-[10px] text-text-tertiary">T%</label>
            <input type="number" min={1} max={100} value={throttlePct} onChange={e => setThrottlePct(Number(e.target.value))}
              className="w-full min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary mt-0.5" />
          </div>
          <div className="flex-1">
            <label className="text-[10px] text-text-tertiary">S%</label>
            <input type="number" min={1} max={100} value={stopPct} onChange={e => setStopPct(Number(e.target.value))}
              className="w-full min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary mt-0.5" />
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>Cancel</Button>
        <Button variant="primary" size="sm" onClick={() => onSave({ scope, period, limit_value: limit, warn_pct: warnPct, throttle_pct: throttlePct, stop_pct: stopPct })}>
          {gate ? 'Update' : 'Create'}
        </Button>
      </div>
    </div>
  )
}
