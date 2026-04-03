// Shared status-to-badge-variant mapping for session, brief, and deliverable statuses.
// Replaces inline ternary chains scattered across pages.

import { Badge, type BadgeVariant } from '@/components/ui/Badge'

type StatusType = 'session' | 'brief' | 'deliverable'

interface StatusBadgeProps {
  status: string
  type: StatusType
  /** Override the displayed text (defaults to raw status string). */
  label?: string
  className?: string
}

const SESSION_VARIANTS: Record<string, BadgeVariant> = {
  active: 'success',
  idle: 'warning',
  completed: 'default',
}

const BRIEF_VARIANTS: Record<string, BadgeVariant> = {
  approved: 'green',
  draft: 'warning',
  rejected: 'error',
}

const DELIVERABLE_VARIANTS: Record<string, BadgeVariant> = {
  approved: 'green',
  pending_review: 'warning',
  rejected: 'error',
}

const TYPE_MAP: Record<StatusType, Record<string, BadgeVariant>> = {
  session: SESSION_VARIANTS,
  brief: BRIEF_VARIANTS,
  deliverable: DELIVERABLE_VARIANTS,
}

/**
 * Renders a Badge with a variant derived from a status string and entity type.
 * Falls back to 'default' for unknown statuses.
 */
export function StatusBadge({ status, type, label, className }: StatusBadgeProps) {
  const variants = TYPE_MAP[type]
  const variant = variants[status] ?? 'default'
  return <Badge variant={variant} className={className}>{label ?? status}</Badge>
}
