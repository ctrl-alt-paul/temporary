/**
 * Small reusable toggle. Used by GeneralSection for timeout + auto-retry rows.
 * @module features/project/settings/sections/general/ToggleSwitch
 */
import { cn } from '@/lib/utils'

interface Props {
  enabled: boolean
  onChange: (next: boolean) => void
}

export function ToggleSwitch({ enabled, onChange }: Props) {
  return (
    <button
      type="button"
      onClick={() => onChange(!enabled)}
      className={cn(
        'relative w-10 h-5 rounded-full transition-colors shrink-0',
        enabled ? 'bg-accent-cyan' : 'bg-bg-tertiary border border-border',
      )}
      aria-pressed={enabled}
    >
      <span className={cn(
        'absolute w-4 h-4 rounded-full bg-white top-0.5 transition-all shadow-sm',
        enabled ? 'left-[22px]' : 'left-0.5',
      )} />
    </button>
  )
}
