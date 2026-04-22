/**
 * Autonomy + execution block of the General pill.
 * Autonomy writes via invokeTool('set_autonomy_mode') (ledgered).
 * Execution writes via PUT /api/pipeline/projects/:id/execution-settings.
 * @module features/project/settings/sections/general/AutonomyExecutionBlock
 */
import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { updateExecutionSettings } from '@/services/ProjectService'
import { invokeTool } from '@/services/DexHqService'
import type { DexAutonomyMode } from '@/types/dex'
import type { ExecutionSettings } from '@/types/project'
import { SettingRow, SettingSection } from '@/features/dex/settings/SettingRow'
import { ToggleSwitch } from './ToggleSwitch'

interface Props {
  projectId: string
  autonomyMode: DexAutonomyMode
  execution: ExecutionSettings | null
  onAutonomyChange: () => void
  onExecChange: () => void
}

const TIMEOUT_PRESETS: { label: string; minutes: number }[] = [
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '2h', minutes: 120 },
  { label: '4h', minutes: 240 },
  { label: '8h', minutes: 480 },
]

const AUTONOMY_OPTIONS: { value: DexAutonomyMode; label: string }[] = [
  { value: 'manual', label: 'Manual — CEO drives every step' },
  { value: 'supervised', label: 'Supervised — CEO confirms major steps' },
  { value: 'autonomous', label: 'Autonomous — exceptions only' },
  { value: 'continuous', label: 'Continuous — end-to-end summaries only' },
]

export function AutonomyExecutionBlock({
  projectId, autonomyMode, execution, onAutonomyChange, onExecChange,
}: Props) {
  const [mode, setMode] = useState<DexAutonomyMode>(autonomyMode)
  useEffect(() => { setMode(autonomyMode) }, [autonomyMode])
  const [savingMode, setSavingMode] = useState(false)

  const [exec, setExec] = useState<ExecutionSettings>(execution ?? {
    timeout_enabled: false, timeout_minutes: 60,
    auto_retry_enabled: false, auto_retry_max: 2,
  })
  useEffect(() => { if (execution) setExec(execution) }, [execution])

  const handleAutonomyChange = async (next: DexAutonomyMode) => {
    const previous = mode
    setMode(next)
    setSavingMode(true)
    try {
      await invokeTool('set_autonomy_mode', { project_id: projectId, mode: next }, { actor: 'ceo', projectId })
      onAutonomyChange()
    } catch (err) {
      console.error('[AutonomyExecutionBlock] autonomy change failed:', err)
      setMode(previous)
    } finally {
      setSavingMode(false)
    }
  }

  const execMutation = useMutation({
    mutationFn: (patch: Partial<ExecutionSettings>) => updateExecutionSettings(projectId, patch),
    onSuccess: (updated) => {
      setExec(updated)
      onExecChange()
    },
  })

  return (
    <SettingSection title="Autonomy & execution">
      <SettingRow
        label="Dex autonomy mode"
        description="How much CEO oversight Dex needs. Manual = CEO drives; continuous = Dex drives end-to-end."
        controlClassName="w-80"
      >
        <select
          value={mode}
          onChange={e => handleAutonomyChange(e.target.value as DexAutonomyMode)}
          disabled={savingMode}
          className="w-full min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary disabled:opacity-50"
        >
          {AUTONOMY_OPTIONS.map(opt => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      </SettingRow>

      <SettingRow
        label="Task timeout"
        description="Hard limit per task — prevents a hung agent from burning budget. Presets: 30m / 1h / 2h / 4h / 8h."
        controlClassName="w-64"
      >
        <div className="flex items-center gap-2 justify-end flex-wrap">
          <ToggleSwitch
            enabled={exec.timeout_enabled}
            onChange={enabled => execMutation.mutate({ ...exec, timeout_enabled: enabled })}
          />
          {exec.timeout_enabled && (
            <>
              <input
                type="number"
                min={5}
                max={480}
                value={exec.timeout_minutes}
                onChange={e => setExec(prev => ({ ...prev, timeout_minutes: Math.max(5, Math.min(480, parseInt(e.target.value) || 60)) }))}
                onBlur={() => execMutation.mutate(exec)}
                className="w-16 min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
              />
              <span className="text-[10px] text-text-tertiary">min</span>
            </>
          )}
        </div>
      </SettingRow>

      {exec.timeout_enabled && (
        <SettingRow
          label="Timeout presets"
          description="Quick-set buttons. The minutes field above accepts custom values."
          controlClassName="w-auto max-w-xs"
        >
          <div className="flex items-center gap-1 flex-wrap justify-end">
            {TIMEOUT_PRESETS.map(preset => {
              const active = exec.timeout_minutes === preset.minutes
              return (
                <button
                  key={preset.minutes}
                  type="button"
                  onClick={() => execMutation.mutate({ ...exec, timeout_minutes: preset.minutes })}
                  className={cn(
                    'text-[11px] px-2 py-1 rounded-md border transition-colors min-h-[28px]',
                    active
                      ? 'bg-accent-cyan/10 border-accent-cyan text-accent-cyan'
                      : 'bg-bg-tertiary border-border text-text-secondary hover:border-accent-cyan/40',
                  )}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </SettingRow>
      )}

      <SettingRow
        label="Auto-retry"
        description="If a task fails (timeout, validation, CLI error), retry this many times. Each retry is a full fresh attempt."
        controlClassName="w-64"
      >
        <div className="flex items-center gap-2 justify-end flex-wrap">
          <ToggleSwitch
            enabled={exec.auto_retry_enabled}
            onChange={enabled => execMutation.mutate({ ...exec, auto_retry_enabled: enabled })}
          />
          {exec.auto_retry_enabled && (
            <>
              <input
                type="number"
                min={1}
                max={5}
                value={exec.auto_retry_max}
                onChange={e => setExec(prev => ({ ...prev, auto_retry_max: Math.max(1, Math.min(5, parseInt(e.target.value) || 2)) }))}
                onBlur={() => execMutation.mutate(exec)}
                className="w-12 min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
              />
              <span className="text-[10px] text-text-tertiary">retries</span>
            </>
          )}
        </div>
      </SettingRow>

      {execMutation.isSuccess && (
        <div className="text-[10px] text-accent-green flex items-center gap-1 justify-end">
          <Check className="w-3 h-3" />
          <span>Saved</span>
        </div>
      )}
    </SettingSection>
  )
}
