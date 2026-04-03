// EmptyState — reusable empty/no-data placeholder with icon, message, and optional action.
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface EmptyStateProps {
  /** Optional icon displayed above the message. */
  icon?: LucideIcon
  message: string
  description?: string
  /** Optional action slot (e.g. a button). */
  action?: ReactNode
  className?: string
}

/** Renders a centred empty state with optional icon, description, and action. */
export function EmptyState({ icon: Icon, message, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center py-12 text-center', className)}>
      {Icon && <Icon className="w-10 h-10 text-text-tertiary mb-3" />}
      <p className="text-text-secondary text-sm font-medium">{message}</p>
      {description && <p className="text-text-tertiary text-xs mt-1 max-w-xs">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
