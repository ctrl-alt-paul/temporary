/**
 * ToggleSwitch — reusable animated toggle switch component.
 * Shared between DevOps and OrgChart pages.
 * @module components/ui/ToggleSwitch
 */

/** Props for the ToggleSwitch component. */
interface ToggleSwitchProps {
  enabled: boolean
  onToggle: () => void
  disabled?: boolean
  label: string
}

/** An accessible toggle switch with animated knob transition. */
export function ToggleSwitch({ enabled, onToggle, disabled, label }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`
        relative inline-flex h-5 w-9 items-center rounded-full transition-colors
        ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
        ${enabled ? 'bg-accent-cyan' : 'bg-bg-tertiary border border-border'}
      `}
    >
      <span
        className={`
          inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform
          ${enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'}
        `}
      />
    </button>
  )
}
