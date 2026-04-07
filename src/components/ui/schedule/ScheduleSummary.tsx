/**
 * ScheduleSummary — Plain-English schedule summary card + next runs preview.
 * Shown for Once and Repeats intents. Hidden for Now.
 */
import { cn } from '@/lib/utils'
import {
  type ScheduleConfig,
  buildSummary,
  getNextRuns,
  formatNextRun,
} from './scheduleUtils'

interface ScheduleSummaryProps {
  config: ScheduleConfig
  className?: string
}

export function ScheduleSummary({ config, className }: ScheduleSummaryProps) {
  if (config.intent === 'now') return null

  const summary = buildSummary(config)
  const nextRuns = config.intent === 'repeats' ? getNextRuns(config) : getNextRuns(config, 1)

  return (
    <div className={cn('space-y-4', className)}>
      {/* Summary card */}
      <div className="rounded-lg bg-bg-tertiary border-l-[3px] border-l-accent-cyan px-4 py-3.5">
        <p className="text-sm text-text-primary leading-relaxed">
          <span className="text-accent-cyan mr-1.5">&#10022;</span>
          {summary}
        </p>
      </div>

      {/* Next runs preview */}
      {nextRuns.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">
            {config.intent === 'once' ? 'Scheduled for' : 'Next runs'}
          </p>
          <div className="flex flex-col gap-2">
            {nextRuns.map((run, i) => (
              <div key={i} className="flex items-center gap-2.5 py-1">
                <div className="w-1.5 h-1.5 rounded-full bg-accent-cyan shrink-0 shadow-[0_0_6px_rgba(0,240,255,0.4)]" />
                <span className="text-sm text-text-secondary">{formatNextRun(run)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
