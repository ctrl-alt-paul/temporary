/**
 * PulseStrip — slim 56px live-metric bar at the top of Calendar (and later, Dex HQ).
 *
 * Replaces the old four-card CalendarStats that consumed ~200px of vertical space.
 * Per spec 03 §3.1: running · approvals · credits · failures + Sleep + STOP.
 *
 * Sleep + STOP are placeholders in Phase A; they render with a tooltip noting
 * Phase B wires the actual /api/dex/stop endpoint and Sleep Dex semantics.
 *
 * @module features/calendar/PulseStrip
 */
import { Activity, AlertCircle, Bell, Gauge, Moon, OctagonAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePulseMetrics } from '@/hooks/usePulseMetrics'

/** Threshold colour for the credits utilisation chip. */
function pctTone(pct: number): string {
  if (pct >= 95) return 'text-accent-red'
  if (pct >= 85) return 'text-accent-amber'
  if (pct >= 70) return 'text-accent-yellow'
  return 'text-accent-green'
}

interface PulseStripProps {
  /** Optional handlers — left null in Phase A renders the buttons disabled with a tooltip. */
  onSleep?: () => void
  onStop?: () => void
  className?: string
}

export function PulseStrip({ onSleep, onStop, className }: PulseStripProps): JSX.Element {
  const { running, approvals, creditsPct, failuresToday } = usePulseMetrics()

  return (
    <div
      className={cn(
        'flex items-center gap-4 px-3 py-2 mb-3 rounded-xl bg-bg-secondary/80 border border-border-subtle',
        'min-h-[44px]',
        className
      )}
      role="status"
      aria-label="Calendar pulse"
    >
      {/* Running */}
      <Metric
        icon={<Activity size={14} className={running > 0 ? 'text-accent-green' : 'text-text-tertiary'} />}
        label="Running"
        value={String(running)}
        tone={running > 0 ? 'text-accent-green' : 'text-text-secondary'}
        pulse={running > 0}
      />

      {/* Approvals (Phase B will populate; Phase A always 0) */}
      <Metric
        icon={<Bell size={14} className={approvals > 0 ? 'text-accent-amber' : 'text-text-tertiary'} />}
        label="Approvals"
        value={String(approvals)}
        tone={approvals > 0 ? 'text-accent-amber' : 'text-text-secondary'}
      />

      {/* Credits utilisation */}
      <Metric
        icon={<Gauge size={14} className={creditsPct != null ? pctTone(creditsPct) : 'text-text-tertiary'} />}
        label="Credits"
        value={creditsPct != null ? `${Math.round(creditsPct)}%` : '—'}
        tone={creditsPct != null ? pctTone(creditsPct) : 'text-text-secondary'}
      />

      {/* Failures today */}
      <Metric
        icon={<AlertCircle size={14} className={failuresToday > 0 ? 'text-accent-red' : 'text-text-tertiary'} />}
        label="Failures"
        value={String(failuresToday)}
        tone={failuresToday > 0 ? 'text-accent-red' : 'text-text-secondary'}
      />

      {/* Spacer pushes controls right */}
      <div className="flex-1" />

      {/* Sleep Dex — placeholder in Phase A */}
      <button
        type="button"
        disabled={!onSleep}
        onClick={onSleep}
        title={onSleep ? 'Pause Dex autonomy' : 'Sleep Dex — coming in Phase B'}
        className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        <Moon size={12} />
        Sleep
      </button>

      {/* STOP — placeholder in Phase A */}
      <button
        type="button"
        disabled={!onStop}
        onClick={onStop}
        title={onStop ? 'Emergency stop all running jobs' : 'STOP — coming in Phase B'}
        className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold text-accent-red hover:bg-accent-red/10 border border-accent-red/30 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        <OctagonAlert size={12} />
        STOP
      </button>
    </div>
  )
}

/** Compact metric pill: icon + label + value, all token-driven. */
function Metric({ icon, label, value, tone, pulse }: {
  icon: React.ReactNode
  label: string
  value: string
  tone: string
  pulse?: boolean
}): JSX.Element {
  return (
    <div className="flex items-center gap-1.5">
      <span className={cn('shrink-0', pulse && 'animate-pulse')}>{icon}</span>
      <span className="text-[10px] uppercase tracking-wider text-text-tertiary">{label}</span>
      <span className={cn('text-sm font-semibold tabular-nums', tone)}>{value}</span>
    </div>
  )
}
