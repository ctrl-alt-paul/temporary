/**
 * Checkbox — dark-themed checkbox with label.
 */
import { cn } from '@/lib/utils'

interface CheckboxProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  className?: string
}

export function Checkbox({ label, checked, onChange, className }: CheckboxProps) {
  return (
    <label className={cn('flex items-center gap-2 cursor-pointer select-none', className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-border bg-bg-tertiary text-accent-cyan focus:ring-accent-cyan/50 focus:ring-2 accent-accent-cyan"
      />
      <span className="text-sm text-text-secondary">{label}</span>
    </label>
  )
}
