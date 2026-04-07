/**
 * StageBreadcrumb — tappable horizontal stage navigation bar.
 * @module components/project/StageBreadcrumb
 */
import { CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useViewportClass } from '@/hooks/useMediaQuery'
import type { StageDefinition } from '@/services/ProjectService'

/** Props for the StageBreadcrumb component. */
interface StageBreadcrumbProps {
  currentStage: string
  selectedStage: string
  stages: StageDefinition[]
  onSelect: (key: string) => void
  stagesWithQueuedTasks?: Set<string>
}

/**
 * Renders a horizontal breadcrumb bar of project stages.
 * Highlights the current stage, marks completed stages, and supports click navigation.
 */
export function StageBreadcrumb({ currentStage, selectedStage, stages, onSelect, stagesWithQueuedTasks }: StageBreadcrumbProps) {
  const currentIdx = stages.findIndex(s => s.key === currentStage)
  const viewportClass = useViewportClass()
  const isNarrowMobile = viewportClass === 'narrow-mobile'

  return (
    <div className="flex items-center gap-0 overflow-x-auto scrollbar-none py-1 pb-2">
      {stages.map((stage, i) => {
        const isReport = stage.key === 'report'
        const isCurrent = i === currentIdx
        const isCompleted = i < currentIdx && !stagesWithQueuedTasks?.has(stage.key)
        const isFuture = i > currentIdx && !isReport
        const isSelected = stage.key === selectedStage

        return (
          <div key={stage.key} className="flex items-center shrink-0">
            {isReport && <div className={cn(isNarrowMobile ? 'w-1.5' : 'w-2 sm:w-3')} />}
            <button
              onClick={() => onSelect(stage.key)}
              className={cn(
                'flex flex-col items-center justify-center text-center transition-all',
                isNarrowMobile ? 'gap-0.5 px-1.5 py-1.5 rounded-lg min-w-[64px] min-h-[72px]' : 'gap-1 px-2 sm:px-3 py-2 rounded-xl min-w-[44px] sm:min-w-[56px]',
                isSelected && isReport && 'bg-accent-purple/10 ring-1 ring-accent-purple/40 shadow-[0_0_16px_rgba(168,85,247,0.15)]',
                isSelected && !isReport && 'bg-accent-cyan/10 ring-1 ring-accent-cyan/40 shadow-[0_0_16px_rgba(0,255,255,0.15)]',
                !isSelected && isReport && 'bg-accent-purple/5 hover:bg-accent-purple/10 border border-accent-purple/20',
                !isSelected && isCompleted && 'bg-accent-green/5 hover:bg-accent-green/10',
                !isSelected && isCurrent && 'hover:bg-accent-cyan/5',
                !isSelected && isFuture && 'opacity-60 hover:opacity-80',
              )}
            >
              <span className={cn(isNarrowMobile ? 'text-lg' : 'text-lg sm:text-xl', isFuture && !isSelected && '')}>{stage.emoji}</span>
              <span className={cn(
                isNarrowMobile ? 'text-[6px] font-medium leading-tight' : 'text-[8px] sm:text-[9px] font-medium leading-tight',
                isSelected && isReport && 'text-accent-purple',
                isSelected && !isReport && 'text-accent-cyan',
                !isSelected && isReport && 'text-accent-purple/70',
                !isSelected && isCompleted && 'text-accent-green',
                !isSelected && isCurrent && 'text-text-secondary',
                !isSelected && isFuture && 'text-text-tertiary',
              )}>
                {stage.label}
              </span>
              {isCompleted && !isSelected && !isReport && <CheckCircle2 className={cn(isNarrowMobile ? 'w-3 h-3' : 'w-2.5 h-2.5', 'text-accent-green')} />}
              {isCurrent && !isSelected && <div className="w-1.5 h-1.5 rounded-full bg-accent-cyan animate-pulse" />}
            </button>
            {i < stages.length - 1 && !isReport && (
              <div className={cn(isNarrowMobile ? 'w-1.5' : 'w-2 sm:w-4', 'h-px mx-0', i < currentIdx ? 'bg-accent-green/40' : 'bg-border/30')} />
            )}
          </div>
        )
      })}
    </div>
  )
}
