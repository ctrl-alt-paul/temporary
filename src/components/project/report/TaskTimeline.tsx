/**
 * TaskTimeline — Gantt-style horizontal timeline showing task durations
 * and retry dots within the project report.
 * @module
 */
import { cn } from '@/lib/utils'
import { formatDurationFromSecs as formatDuration } from '@/infra/format-time/format-duration'
import { formatTimeShort } from '@/services/dateTimeFormat'

const STAGE_EMOJIS: Record<string, string> = {
  spec: '📐', design: '🎨', build: '🔨', test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈',
}

export interface TimelineTask {
  id: string
  title: string
  stage: string
  status: string
  started_at: string | null
  completed_at: string | null
  attempt_count: number
}

export interface TaskTimelineProps {
  tasks: TimelineTask[]
}

export function TaskTimeline({ tasks }: TaskTimelineProps) {
  const withTimes = tasks.filter(t => t.started_at)
  if (withTimes.length === 0) return null

  const allStarts = withTimes.map(t => new Date(t.started_at!).getTime())
  const allEnds = withTimes.map(t => t.completed_at ? new Date(t.completed_at).getTime() : Date.now())
  const minTime = Math.min(...allStarts)
  const maxTime = Math.max(...allEnds)
  const range = maxTime - minTime || 1

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <div className="px-3 py-2 bg-bg-tertiary/50 border-b border-border">
        <span className="text-xs font-semibold text-text-primary">Task Timeline</span>
      </div>
      <div className="px-3 py-2 space-y-1">
        {withTimes.map(t => {
          const start = new Date(t.started_at!).getTime()
          const end = t.completed_at ? new Date(t.completed_at).getTime() : Date.now()
          const left = ((start - minTime) / range) * 100
          const width = Math.max(2, ((end - start) / range) * 100)
          const color = t.status === 'done' ? 'bg-accent-green' : t.status === 'blocked' ? 'bg-accent-red' : 'bg-accent-amber'

          return (
            <div key={t.id} className="flex items-center gap-2">
              <span className="text-[10px] text-text-tertiary w-32 truncate shrink-0" title={t.title}>
                {STAGE_EMOJIS[t.stage]} {t.title}
              </span>
              <div className="flex-1 h-4 bg-bg-tertiary rounded-sm relative overflow-hidden">
                <div
                  className={cn('absolute h-full rounded-sm transition-all', color)}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  title={`${formatDuration(Math.round((end - start) / 1000))}`}
                />
                {/* Attempt dots */}
                {t.attempt_count > 1 && Array.from({ length: t.attempt_count - 1 }).map((_, i) => (
                  <div key={i} className="absolute w-1 h-1 rounded-full bg-accent-yellow top-1.5"
                    style={{ left: `${left + (width / t.attempt_count) * (i + 1)}%` }} />
                ))}
              </div>
            </div>
          )
        })}
        {/* Time axis labels */}
        <div className="flex items-center gap-2 mt-1">
          <div className="w-32 shrink-0" />
          <div className="flex-1 flex justify-between text-[9px] text-text-quaternary font-mono">
            <span>{formatTimeShort(minTime)}</span>
            <span>{formatDuration(Math.round(range / 1000))}</span>
            <span>{formatTimeShort(maxTime)}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
