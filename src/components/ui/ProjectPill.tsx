/**
 * ProjectPill — compact project indicator (colour dot + name) for use on calendar
 * blocks, activity rows, and history items. Project colour is derived from the
 * project ID for stable assignment without needing a per-project colour DB column.
 *
 * @module components/ui/ProjectPill
 */
import { cn } from '@/lib/utils'

interface ProjectPillProps {
  projectId?: string | null
  projectName?: string | null
  /** Visual size; pill (default) shows label, dot-only is just the colour swatch. */
  variant?: 'pill' | 'dot'
  className?: string
}

/** Six neon dot tones — one of these is picked deterministically per project. */
const DOT_TONES = [
  'bg-accent-cyan',
  'bg-accent-magenta',
  'bg-accent-purple',
  'bg-accent-amber',
  'bg-accent-green',
  'bg-accent-blue',
] as const

/**
 * Pick a stable colour tone for a project ID via a small hash.
 * Keeps the same project consistently coloured without touching the DB.
 */
function toneForProject(id: string | null | undefined): string {
  if (!id) return 'bg-text-tertiary'
  let hash = 0
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0
  }
  return DOT_TONES[Math.abs(hash) % DOT_TONES.length]
}

/**
 * Render a project indicator. Returns null when neither id nor name provided
 * (so consumers don't have to gate the call site).
 */
export function ProjectPill({ projectId, projectName, variant = 'pill', className }: ProjectPillProps): JSX.Element | null {
  if (!projectId && !projectName) return null
  const tone = toneForProject(projectId)
  const label = projectName ?? projectId ?? ''
  if (variant === 'dot') {
    return <span className={cn('inline-block w-1.5 h-1.5 rounded-full', tone, className)} title={label} aria-label={label} />
  }
  return (
    <span className={cn('inline-flex items-center gap-1 text-[10px] text-text-tertiary', className)} title={label}>
      <span className={cn('w-1.5 h-1.5 rounded-full', tone)} aria-hidden />
      <span className="truncate max-w-[100px]">{label}</span>
    </span>
  )
}
