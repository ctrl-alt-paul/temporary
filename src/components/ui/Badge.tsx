import { type HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export type BadgeVariant =
  | 'default'
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'cyan'
  | 'magenta'
  | 'green'
  | 'amber'
  | 'red'
  | 'purple'
  | 'blue'
  | 'orange'

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant
  /** Show a dot indicator before the text */
  dot?: boolean
}

const variants: Record<BadgeVariant, string> = {
  default: 'bg-bg-tertiary text-text-secondary',
  success: 'bg-accent-green/15 text-accent-green',
  warning: 'bg-accent-amber/15 text-accent-amber',
  error: 'bg-accent-red/15 text-accent-red',
  info: 'bg-accent-cyan/15 text-accent-cyan',
  cyan: 'bg-accent-cyan/15 text-accent-cyan',
  magenta: 'bg-accent-magenta/15 text-accent-magenta',
  green: 'bg-accent-green/15 text-accent-green',
  amber: 'bg-accent-amber/15 text-accent-amber',
  red: 'bg-accent-red/15 text-accent-red',
  purple: 'bg-accent-purple/15 text-accent-purple',
  blue: 'bg-accent-blue/15 text-accent-blue',
  orange: 'bg-accent-orange/15 text-accent-orange',
}

const dotColors: Record<BadgeVariant, string> = {
  default: 'bg-text-tertiary',
  success: 'bg-accent-green',
  warning: 'bg-accent-amber',
  error: 'bg-accent-red',
  info: 'bg-accent-cyan',
  cyan: 'bg-accent-cyan',
  magenta: 'bg-accent-magenta',
  green: 'bg-accent-green',
  amber: 'bg-accent-amber',
  red: 'bg-accent-red',
  purple: 'bg-accent-purple',
  blue: 'bg-accent-blue',
  orange: 'bg-accent-orange',
}

export function Badge({ className, variant = 'default', dot = false, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium',
        variants[variant],
        className
      )}
      {...props}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full', dotColors[variant])} />}
      {children}
    </span>
  )
}
