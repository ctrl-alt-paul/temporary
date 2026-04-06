import { ChevronLeft, ChevronRight, Palette, Plus } from 'lucide-react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/utils'

export type CalendarView = 'week' | 'month' | 'agenda'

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
}

const views: { value: CalendarView; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'agenda', label: 'Agenda' },
]

export function CalendarHeader({
  view, onViewChange, dateLabel, onPrev, onNext, onToday, legendOpen, onToggleLegend, onSchedule,
}: CalendarHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
      <div className="flex items-center gap-4 flex-wrap">
        <h1 className="text-2xl font-semibold text-text-primary flex items-center gap-2">
          <span>Calendar</span>
        </h1>

        {/* View tabs */}
        <div className="flex bg-bg-secondary border border-border-subtle rounded-lg p-0.5">
          {views.map((v) => (
            <button
              key={v.value}
              onClick={() => onViewChange(v.value)}
              className={cn(
                'px-4 py-1.5 rounded-md text-[13px] font-medium transition-all border border-transparent',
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
        <div className="flex items-center gap-2">
          <button onClick={onPrev} className="w-8 h-8 flex items-center justify-center rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors">
            <ChevronLeft size={16} />
          </button>
          <span className="text-sm font-semibold text-text-primary min-w-[140px] text-center">{dateLabel}</span>
          <button onClick={onNext} className="w-8 h-8 flex items-center justify-center rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors">
            <ChevronRight size={16} />
          </button>
          <button onClick={onToday} className="px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary bg-bg-secondary border border-border-subtle rounded-lg hover:bg-bg-hover transition-colors">
            Today
          </button>
        </div>

        {/* Legend toggle */}
        <button
          onClick={onToggleLegend}
          className={cn(
            'w-8 h-8 flex items-center justify-center rounded-lg border transition-colors',
            legendOpen
              ? 'bg-accent-cyan/10 border-accent-cyan/30 text-accent-cyan'
              : 'bg-bg-secondary border-border-subtle text-text-tertiary hover:text-text-secondary hover:bg-bg-hover'
          )}
          title="Colour legend"
        >
          <Palette size={14} />
        </button>
      </div>

      <Button onClick={onSchedule} className="gap-1.5 w-full sm:w-auto">
        <Plus size={16} />
        Schedule
      </Button>
    </div>
  )
}
