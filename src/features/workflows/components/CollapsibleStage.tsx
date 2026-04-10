/**
 * Collapsible stage card — used in the AI review flow to show each
 * step (Review, Verify, Recommendations, Changes) as an expandable
 * section with a status indicator.
 *
 * Pass 4 polish.
 */
import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, CheckCircle2, Loader2, Clock, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'

export type StageStatus = 'pending' | 'in_progress' | 'completed' | 'warning' | 'error'

interface Props {
  title: string
  status: StageStatus
  /** Short summary shown next to the title when collapsed */
  summary?: string
  /** Stage number for visual ordering */
  step?: number
  /** Start expanded */
  defaultOpen?: boolean
  children: ReactNode
  /** Extra content shown in the header row (buttons etc.) */
  headerActions?: ReactNode
}

const STATUS_CONFIG: Record<StageStatus, { icon: typeof CheckCircle2; color: string }> = {
  pending:     { icon: Clock,          color: 'text-text-tertiary' },
  in_progress: { icon: Loader2,        color: 'text-accent-cyan' },
  completed:   { icon: CheckCircle2,   color: 'text-accent-green' },
  warning:     { icon: AlertTriangle,  color: 'text-accent-amber' },
  error:       { icon: AlertTriangle,  color: 'text-accent-red' },
}

export function CollapsibleStage({
  title, status, summary, step, defaultOpen = false, children, headerActions,
}: Props) {
  const [open, setOpen] = useState(defaultOpen)
  const cfg = STATUS_CONFIG[status]
  const StatusIcon = cfg.icon

  return (
    <div className={cn(
      'rounded-xl border transition-colors',
      status === 'completed' ? 'border-accent-green/20 bg-bg-secondary' :
      status === 'in_progress' ? 'border-accent-cyan/30 bg-bg-secondary' :
      status === 'error' ? 'border-accent-red/20 bg-bg-secondary' :
      'border-border bg-bg-secondary',
    )}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-3 px-4 py-3 text-left"
      >
        {/* Step number */}
        {step != null && (
          <span className={cn(
            'shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold',
            status === 'completed' ? 'bg-accent-green/15 text-accent-green' :
            status === 'in_progress' ? 'bg-accent-cyan/15 text-accent-cyan' :
            'bg-bg-tertiary text-text-tertiary',
          )}>
            {step}
          </span>
        )}

        {/* Status icon */}
        <StatusIcon
          size={16}
          className={cn(cfg.color, status === 'in_progress' && 'animate-spin')}
        />

        {/* Title + summary */}
        <div className="flex-1 min-w-0">
          <span className="text-sm font-semibold text-text-primary">{title}</span>
          {summary && (
            <span className="text-[11px] text-text-tertiary ml-2">{summary}</span>
          )}
        </div>

        {/* Header actions (rendered inline, stop propagation on click) */}
        {headerActions && (
          <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-2 shrink-0">
            {headerActions}
          </div>
        )}

        {/* Chevron */}
        <div className="shrink-0 text-text-tertiary">
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </div>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-0">
          {children}
        </div>
      )}
    </div>
  )
}
