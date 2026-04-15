/**
 * StatusFill — token-driven visual encoding for job/task status per spec 03 §6.1.
 * Returns the className triplet (fill, border, glow) for a given status so JobBlock,
 * activity rows, and history items stay visually consistent.
 *
 * Source of truth for status palette. If new statuses appear, add them here once
 * and every consumer picks them up.
 *
 * @module components/ui/StatusFill
 */

export type JobStatus =
  | 'queued'
  | 'scheduled'
  | 'running'
  | 'completed'
  | 'failed'
  | 'paused'
  | 'cancelled'
  | 'system'

export interface StatusFillClasses {
  /** Background fill (semi-transparent neon tint). */
  fill: string
  /** Border (left-bar accent or full border depending on context). */
  border: string
  /** Optional glow class — applied to running/failed for emphasis. */
  glow: string
  /** Status indicator dot colour. */
  dot: string
  /** Foreground text colour for in-block content. */
  text: string
}

/**
 * Tailwind class triplets per status. Notion-Calendar-inspired:
 *   - very subtle fill (8-12% tint of accent colour)
 *   - strong solid left border (matches accent at full opacity)
 *   - no rounded corners on the left edge so the bar reads as a clean stripe
 *   - glow ONLY on running (visual heartbeat) and failed (alert) — every other
 *     state is calm so the eye rests on what matters.
 * Border on the wrapper itself is full but transparent — only the left edge shows.
 */
const STATUS_CLASSES: Record<JobStatus, StatusFillClasses> = {
  queued:    { fill: 'bg-text-tertiary/10',    border: 'border-text-tertiary/60',  glow: '', dot: 'bg-text-tertiary', text: 'text-text-secondary' },
  scheduled: { fill: 'bg-accent-cyan/10',      border: 'border-accent-cyan',       glow: '', dot: 'bg-accent-cyan',   text: 'text-text-primary'   },
  running:   { fill: 'bg-accent-amber/12',     border: 'border-accent-amber',      glow: 'neon-glow-running', dot: 'bg-accent-amber', text: 'text-text-primary' },
  completed: { fill: 'bg-accent-green/8',      border: 'border-accent-green/70',   glow: '', dot: 'bg-accent-green',  text: 'text-text-secondary' },
  failed:    { fill: 'bg-accent-red/12',       border: 'border-accent-red',        glow: 'neon-glow-failed',  dot: 'bg-accent-red',   text: 'text-text-primary' },
  paused:    { fill: 'bg-accent-purple/10',    border: 'border-accent-purple/70',  glow: '', dot: 'bg-accent-purple', text: 'text-text-secondary' },
  cancelled: { fill: 'bg-bg-tertiary/40',      border: 'border-border-subtle',     glow: '', dot: 'bg-text-tertiary', text: 'text-text-tertiary'  },
  system:    { fill: 'bg-accent-orange/12',    border: 'border-accent-orange',     glow: '', dot: 'bg-accent-orange', text: 'text-text-primary'   },
}

/**
 * Resolve the status fill triplet for a given status string. Unknown statuses fall
 * back to queued styling so unexpected backend values don't break the layout.
 */
export function getStatusFill(status: string | null | undefined): StatusFillClasses {
  return STATUS_CLASSES[(status ?? 'queued') as JobStatus] ?? STATUS_CLASSES.queued
}
