/**
 * ScheduleSettingsSection — model, priority, budget, notify, and duration controls
 * for the ScheduleDialog.
 */
import { Input } from '@/components/ui/Input'
import { Select, type SelectOption } from '@/components/ui/Select'
import { ModelSelector } from '@/components/ui/ModelSelector'
import type { JobPriority } from '@/services/WorkQueueService'

type NotifyOption = 'none' | 'dashboard' | 'telegram' | 'both'

const PRIORITY_OPTIONS: SelectOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
]

const NOTIFY_OPTIONS: SelectOption[] = [
  { value: 'none', label: 'None' },
  { value: 'dashboard', label: 'Dashboard' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'both', label: 'Both' },
]

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs text-text-secondary font-semibold uppercase tracking-wide">
      {children}
    </p>
  )
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] text-text-secondary uppercase tracking-wide font-medium">{label}</label>
      {children}
    </div>
  )
}

interface ScheduleSettingsSectionProps {
  model: string | null
  setModel: (m: string | null) => void
  priority: JobPriority
  setPriority: (p: JobPriority) => void
  budgetCap: string
  setBudgetCap: (b: string) => void
  notify: NotifyOption
  setNotify: (n: NotifyOption) => void
  duration: number
  setDuration: (d: number) => void
  isDesktop: boolean
}

export function ScheduleSettingsSection({
  model, setModel, priority, setPriority, budgetCap, setBudgetCap,
  notify, setNotify, duration, setDuration, isDesktop,
}: ScheduleSettingsSectionProps) {
  return (
    <div className="space-y-3">
      <SectionLabel>Settings</SectionLabel>

      <FormField label="Model">
        <ModelSelector value={model} onChange={setModel} className="text-sm" />
      </FormField>

      <div className={`grid gap-3 ${isDesktop ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <FormField label="Priority">
          <Select
            value={priority}
            onChange={v => setPriority(v as JobPriority)}
            options={PRIORITY_OPTIONS}
            size="sm"
          />
        </FormField>
        <FormField label="Duration (minutes)">
          <Input
            type="number"
            min={1}
            max={480}
            value={duration}
            onChange={e => setDuration(Number(e.target.value))}
            className="h-9 text-sm w-24"
          />
        </FormField>
      </div>

      <div className={`grid gap-3 ${isDesktop ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <FormField label="Budget Cap (USD)">
          <Input
            type="number"
            min={0}
            step={0.01}
            value={budgetCap}
            onChange={e => setBudgetCap(e.target.value)}
            placeholder="No limit"
            className="h-9 text-sm"
          />
        </FormField>
        <FormField label="Notify">
          <Select
            value={notify}
            onChange={v => setNotify(v as NotifyOption)}
            options={NOTIFY_OPTIONS}
            size="sm"
          />
        </FormField>
      </div>
    </div>
  )
}
