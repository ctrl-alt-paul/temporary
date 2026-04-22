/**
 * SettingRow — consistent layout for a single setting within a Dex Settings tab.
 * Shows label, description, and a control (input/select/toggle) on the right.
 * @module features/dex/settings/SettingRow
 */
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface SettingRowProps {
  /** Setting name displayed prominently. Accepts inline icons alongside text. */
  label: ReactNode
  /** Brief description of what this setting does. */
  description: ReactNode
  /** The control element (Input, Select, ToggleSwitch, etc.) */
  children: ReactNode
  /** Optional extra CSS class on the outer container. */
  className?: string
  /** Whether to use full-width layout (control below label). */
  fullWidth?: boolean
  /**
   * Override the right-column width (default `shrink-0 w-48` = 192px).
   * Pass a Tailwind width class (e.g. `w-80`) to accommodate long option
   * labels like "Continuous — end-to-end summaries only".
   * Only applies when `fullWidth` is false.
   */
  controlClassName?: string
}

/** A single setting row with label + description on the left, control on the right. */
export function SettingRow({ label, description, children, className, fullWidth, controlClassName }: SettingRowProps) {
  if (fullWidth) {
    return (
      <div className={cn('py-4 first:pt-0 last:pb-0', className)}>
        <div className="mb-2">
          <p className="text-sm font-medium text-text-primary">{label}</p>
          <p className="text-xs text-text-tertiary mt-0.5 leading-relaxed">{description}</p>
        </div>
        <div>{children}</div>
      </div>
    )
  }

  return (
    <div className={cn('flex items-start justify-between gap-6 py-4 first:pt-0 last:pb-0', className)}>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-text-primary">{label}</p>
        <p className="text-xs text-text-tertiary mt-0.5 leading-relaxed">{description}</p>
      </div>
      <div className={cn('shrink-0 w-48', controlClassName)}>{children}</div>
    </div>
  )
}

/** Section divider with a heading inside a tab. */
export function SettingSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1 divide-y divide-border/50">
      <h4 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider pb-2">{title}</h4>
      <div className="divide-y divide-border/50">
        {children}
      </div>
    </div>
  )
}
