import { cn } from '@/lib/utils'
import type { ChipData } from './useStatusData'

interface StatusChipProps {
  chip: ChipData
  compact?: boolean
}

export function StatusChip({ chip, compact }: StatusChipProps) {
  return (
    <div className="rounded-lg border border-border/40 bg-bg-tertiary/40 px-2 py-1 flex items-center gap-1.5 flex-shrink-0">
      <span className="text-[10px] font-bold uppercase tracking-wide whitespace-nowrap text-text-secondary">
        {chip.label}
      </span>
      <span className={cn('text-[12px] font-extrabold tabular-nums whitespace-nowrap', chip.toneClass)}>
        {chip.value ?? `${chip.pct}%`}
      </span>
      {!compact && chip.resetLabel && (
        <span className="text-[10px] text-text-tertiary whitespace-nowrap">
          {chip.resetLabel}
        </span>
      )}
    </div>
  )
}
