/**
 * SystemStepsEditor — step builder for system work-queue jobs.
 * Each step specifies an allowlisted command, arguments, and timeout.
 */
import { X } from 'lucide-react'
import { Input } from '@/components/ui/Input'
import { Select, type SelectOption } from '@/components/ui/Select'

export interface SystemStep {
  command: string
  args: string
  timeoutMs: number
}

export const DEFAULT_SYSTEM_STEP: SystemStep = { command: 'qmd', args: '', timeoutMs: 120000 }

/** Commands available for system jobs — must match server SYSTEM_COMMAND_ALLOWLIST */
const SYSTEM_COMMANDS: SelectOption[] = [
  { value: 'qmd', label: 'qmd' },
  { value: 'echo', label: 'echo' },
  { value: 'date', label: 'date' },
  { value: 'uptime', label: 'uptime' },
]

interface SystemStepsEditorProps {
  steps: SystemStep[]
  onChange: React.Dispatch<React.SetStateAction<SystemStep[]>>
}

export function SystemStepsEditor({ steps, onChange }: SystemStepsEditorProps) {
  const updateStep = (i: number, patch: Partial<SystemStep>) => {
    onChange(prev => prev.map((s, idx) => idx === i ? { ...s, ...patch } : s))
  }
  const removeStep = (i: number) => {
    onChange(prev => prev.filter((_, idx) => idx !== i))
  }
  const addStep = () => {
    onChange(prev => [...prev, { ...DEFAULT_SYSTEM_STEP }])
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-[10px] text-text-secondary uppercase tracking-wide font-medium">Steps</label>
        <button type="button" onClick={addStep}
          className="text-[10px] font-medium text-accent-cyan hover:underline">
          + Add step
        </button>
      </div>
      {steps.map((step, i) => (
        <div key={i} className="flex gap-2 items-start rounded-lg border border-border-subtle bg-bg-tertiary p-2">
          <div className="flex-shrink-0 w-24">
            <Select
              value={step.command}
              onChange={v => updateStep(i, { command: v })}
              options={SYSTEM_COMMANDS}
              size="sm"
            />
          </div>
          <div className="flex-1">
            <Input
              value={step.args}
              onChange={e => updateStep(i, { args: e.target.value })}
              placeholder="Arguments (space-separated)"
              className="h-8 text-xs"
            />
          </div>
          <div className="flex-shrink-0 w-20">
            <Input
              type="number"
              min={1}
              step={1}
              value={step.timeoutMs / 1000}
              onChange={e => updateStep(i, { timeoutMs: Number(e.target.value) * 1000 })}
              className="h-8 text-xs"
              title="Timeout (seconds)"
            />
          </div>
          {steps.length > 1 && (
            <button type="button" onClick={() => removeStep(i)}
              className="flex-shrink-0 p-1 text-text-tertiary hover:text-accent-red transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center">
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      <p className="text-[10px] text-text-tertiary">
        Steps run sequentially. Timeout is in seconds. Only allowlisted commands are accepted.
      </p>
    </div>
  )
}
