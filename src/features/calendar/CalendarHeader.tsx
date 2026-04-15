import { ChevronLeft, ChevronRight, Palette, Plus, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui'
import { PageHeader } from '@/components/layout'
import { cn } from '@/lib/utils'
import { useViewportClass } from '@/hooks/useMediaQuery'
import { usePulseMetrics } from '@/hooks/usePulseMetrics'

export type CalendarView = 'day' | '4day' | 'week' | 'month' | 'history'

interface CalendarHeaderProps {
  view: CalendarView
  onViewChange: (v: CalendarView) => void
  dateLabel: string
  onPrev: () => void
  onNext: () => void
  onToday: () => void
  legendOpen: boolean
  onToggleLegend: () => void
  onSchedule?: () => void
  /** Triggered by the "Rerun failed (N)" header button — caller handles confirm + API call. */
  onRerunFailed?: () => void
}

const views: { value: CalendarView; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: '4day', label: '4-Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'history', label: 'History' },
]

export function CalendarHeader({
  view, onViewChange, dateLabel, onPrev, onNext, onToday, legendOpen, onToggleLegend, onSchedule, onRerunFailed,
}: CalendarHeaderProps) {
  const viewportClass = useViewportClass()
  const isNarrowMobile = viewportClass === 'narrow-mobile'
  const { failuresToday } = usePulseMetrics()
  return (
    <>
      {/* Title row matches PageHeader styling (Dashboard, etc.) so the heading
          aligns vertically with other top-level pages. Schedule + Rerun-failed
          live here as page-level actions. */}
      <PageHeader
        title="Calendar"
        actions={
          <div className="flex items-center gap-2">
            {failuresToday > 0 && onRerunFailed && (
              <Button variant="secondary" onClick={onRerunFailed} className="gap-1.5" title="Re-fire every job that failed today">
                <RotateCcw size={14} />
                Rerun failed ({failuresToday})
              </Button>
            )}
            <Button onClick={onSchedule} className="gap-1.5">
              <Plus size={16} />
              Schedule
            </Button>
          </div>
        }
      />

      {/* Toolbar — view tabs, date nav, legend toggle */}
      <div className="flex flex-col gap-3 mb-3 lg:flex-row lg:items-center lg:justify-between">
        {/* View tabs */}
        <div className={cn('flex bg-bg-secondary border border-border-subtle rounded-lg p-0.5', isNarrowMobile && 'w-full')}>
          {views.map((v) => (
            <button
              key={v.value}
              onClick={() => onViewChange(v.value)}
              className={cn(
                isNarrowMobile ? 'flex-1 px-2 py-2 rounded-md text-xs font-medium transition-all border border-transparent' : 'px-4 py-1.5 rounded-md text-[13px] font-medium transition-all border border-transparent',
                view === v.value
                  ? 'bg-bg-tertiary text-accent-cyan border-accent-cyan/30 shadow-[0_0_8px_rgba(34,211,238,0.12)]'
                  : 'text-text-tertiary hover:text-text-secondary'
              )}
            >
              {v.label}
            </button>
          ))}
        </div>

        {/* Date navigation */}
        <div className={cn('flex items-center gap-2', isNarrowMobile && 'flex-wrap')}>
          <button onClick={onPrev} className="w-10 h-10 flex items-center justify-center rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors">
            <ChevronLeft size={16} />
          </button>
          <span className={cn('text-sm font-semibold text-text-primary text-center', isNarrowMobile ? 'order-first w-full' : 'min-w-[140px]')}>{dateLabel}</span>
          <button onClick={onNext} className="w-10 h-10 flex items-center justify-center rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors">
            <ChevronRight size={16} />
          </button>
          <button onClick={onToday} className="px-3 min-h-[44px] text-xs font-medium text-text-secondary hover:text-text-primary bg-bg-secondary border border-border-subtle rounded-lg hover:bg-bg-hover transition-colors">
            Today
          </button>
        </div>

        {/* Legend toggle */}
        <button
          onClick={onToggleLegend}
          className={cn(
            'w-10 h-10 flex items-center justify-center rounded-lg border transition-colors',
            legendOpen
              ? 'bg-accent-cyan/10 border-accent-cyan/30 text-accent-cyan'
              : 'bg-bg-secondary border-border-subtle text-text-tertiary hover:text-text-secondary hover:bg-bg-hover'
          )}
          title="Colour legend"
        >
          <Palette size={14} />
        </button>
      </div>
    </>
  )
}
