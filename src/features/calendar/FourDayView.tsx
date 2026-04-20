/**
 * FourDayView — 4-column time grid for wide-mobile (500–768px).
 *
 * Shows 4 consecutive days in a time-grid layout with enough column width
 * to keep job titles readable. Includes a bottom detail tray for viewing
 * full job info without leaving the calendar.
 *
 * @module features/calendar/FourDayView
 */
import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { X } from 'lucide-react'
import { Badge } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { WorkQueueJob } from '@/services/WorkQueueService'
import { formatDateTime } from '@/services/dateTimeFormat'
import { JobBlock } from './JobBlock'
import {
  getNDays,
  isSameDay,
  isToday,
  formatHour,
  getJobTime,
  getJobColour,
  getJobKey,
  getModelShort,
  jobTimeToPixels,
  jobDurationToHeight,
  cronToHuman,
} from './calendarUtils'
import { layoutOverlaps, pushDownForInflated } from './overlapLayout'

// Full 24-hour grid, 12 hours visible by default (6am-6pm). Hour-row height
// computed dynamically from availableHeight so the daytime band fills the viewport.
const START_HOUR = 0
const END_HOUR = 23
const TOTAL_HOURS = END_HOUR - START_HOUR + 1
const INITIAL_VISIBLE_HOUR = 6
const VISIBLE_HOURS = 12
const MIN_HOUR_HEIGHT = 40
const FALLBACK_HOUR_HEIGHT = 60
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

interface FourDayViewProps {
  dateAnchor: Date
  jobs: WorkQueueJob[]
  onSelectJob: (job: WorkQueueJob) => void
  onScheduleAt?: (date: Date, hour: number) => void
  /** Pixels available for the scrollable grid body. When null, fallback HOUR_HEIGHT used. */
  availableHeight?: number | null
}

export function FourDayView({ dateAnchor, jobs, onSelectJob, onScheduleAt, availableHeight }: FourDayViewProps) {
  const days = useMemo(() => getNDays(dateAnchor, 4), [dateAnchor])
  const [trayJob, setTrayJob] = useState<WorkQueueJob | null>(null)
  const [nowPos, setNowPos] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const nowLineRef = useRef<HTMLDivElement>(null)

  // Direct measurement of scroll body — same pattern as WeekView. Reliable
  // because it accounts for day-headers row inside FourDayView.
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => setMeasuredHeight(el.clientHeight)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    window.addEventListener('resize', update)
    return () => { ro.disconnect(); window.removeEventListener('resize', update) }
  }, [])

  const hourHeight = useMemo(() => {
    const source = measuredHeight ?? availableHeight ?? null
    return source ? Math.max(MIN_HOUR_HEIGHT, Math.floor(source / VISIBLE_HOURS)) : FALLBACK_HOUR_HEIGHT
  }, [measuredHeight, availableHeight])

  // Group jobs by day
  const jobsByDay = useMemo(() => {
    const map = new Map<number, WorkQueueJob[]>()
    for (const day of days) map.set(day.getTime(), [])
    for (const job of jobs) {
      const jobDate = getJobTime(job)
      for (const day of days) {
        if (isSameDay(jobDate, day)) {
          map.get(day.getTime())!.push(job)
          break
        }
      }
    }
    return map
  }, [days, jobs])

  // Now line position
  useEffect(() => {
    const update = () => {
      const now = new Date()
      const hours = now.getHours() + now.getMinutes() / 60
      setNowPos((hours - START_HOUR) * hourHeight)
    }
    update()
    const iv = setInterval(update, 60_000)
    return () => clearInterval(iv)
  }, [hourHeight])

  // Scroll grid to 6am on mount; if today and now is outside the daytime band, scroll to now.
  useEffect(() => {
    const timer = setTimeout(() => {
      const scroll = scrollRef.current
      if (!scroll) return
      const now = new Date()
      const currentHour = now.getHours() + now.getMinutes() / 60
      const todayInView = days.some((d) => isToday(d))
      const target = todayInView && (currentHour < 6 || currentHour > 18)
        ? Math.max(0, (currentHour - 1 - START_HOUR) * hourHeight)
        : (INITIAL_VISIBLE_HOUR - START_HOUR) * hourHeight
      scroll.scrollTop = target
    }, 80)
    return () => clearTimeout(timer)
  }, [days, hourHeight])

  const handleJobClick = useCallback((job: WorkQueueJob) => {
    if (trayJob && getJobKey(trayJob) === getJobKey(job)) {
      setTrayJob(null)
    } else {
      setTrayJob(job)
    }
  }, [trayJob])

  const handleFullDetails = useCallback(() => {
    if (trayJob) {
      onSelectJob(trayJob)
      setTrayJob(null)
    }
  }, [trayJob, onSelectJob])

  return (
    <div>
      <div className="bg-bg-secondary border border-border-subtle rounded-xl overflow-hidden">
        {/* Day headers */}
        <div className="grid border-b border-border" style={{ gridTemplateColumns: '40px repeat(4, 1fr)' }}>
          <div className="p-2 border-r border-border-subtle" />
          {days.map((day, i) => {
            const today = isToday(day)
            return (
              <div
                key={i}
                className={cn(
                  'px-1 py-2.5 text-center border-r border-border-subtle last:border-r-0 text-xs',
                  today ? 'text-accent-cyan bg-accent-cyan/[0.04]' : 'text-text-secondary'
                )}
              >
                <div className={cn('font-medium uppercase tracking-wide text-[11px]', today && 'text-accent-cyan')}>
                  {DAY_NAMES[day.getDay()]}
                </div>
                <div className={cn('text-xl font-semibold leading-tight mt-0.5', today && 'text-accent-cyan')}>
                  {day.getDate()}
                </div>
              </div>
            )
          })}
        </div>

        {/* Grid body */}
        <div
          ref={scrollRef}
          className="overflow-y-auto"
          style={{ maxHeight: availableHeight != null ? `${availableHeight}px` : (trayJob ? 'calc(100vh - 420px)' : 'calc(100vh - 280px)') }}
        >
          <div className="grid relative" style={{ gridTemplateColumns: '40px repeat(4, 1fr)' }}>
            {/* Time column */}
            <div className="border-r border-border-subtle">
              {Array.from({ length: TOTAL_HOURS }, (_, i) => (
                <div key={i} style={{ height: hourHeight }} className="px-1 pt-0.5 text-[10px] font-medium text-text-tertiary text-right leading-none">
                  {formatHour(START_HOUR + i)}
                </div>
              ))}
            </div>

            {/* Day columns */}
            {days.map((day, dayIdx) => {
              const today = isToday(day)
              const dayJobs = jobsByDay.get(day.getTime()) ?? []

              return (
                <div
                  key={dayIdx}
                  className={cn('relative border-r border-border-subtle last:border-r-0', today && 'bg-accent-cyan/[0.02]')}
                >
                  {/* Hour lines */}
                  {Array.from({ length: TOTAL_HOURS }, (_, i) => (
                    <div
                      key={i}
                      style={{ height: hourHeight }}
                      className="border-b border-border-subtle cursor-pointer hover:bg-bg-hover/30 transition-colors"
                      onClick={() => onScheduleAt?.(day, START_HOUR + i)}
                    />
                  ))}

                  {/* Now line */}
                  {today && nowPos >= 0 && nowPos <= TOTAL_HOURS * hourHeight && (
                    <div
                      ref={nowLineRef}
                      className="absolute left-0 right-0 h-0.5 bg-accent-cyan z-10"
                      style={{ top: nowPos, boxShadow: '0 0 8px rgba(0,240,255,0.4)' }}
                    >
                      <div className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full bg-accent-cyan shadow-[0_0_6px_rgba(0,240,255,0.6)]" />
                    </div>
                  )}

                  {/* Job blocks — laid out into lanes for overlap, with running
                      min-height. pushDownForInflated shifts each subsequent
                      block in a lane down when a prior block's rendered
                      height overflows its time-based slot (Gloworm 2.1 fix). */}
                  {(() => {
                    const laid = layoutOverlaps(dayJobs)
                    const measured = laid.map(({ job, lane, totalLanes }) => {
                      const scheduledAt = job.scheduled_at ?? job.next_run_at ?? job.created_at
                      const top = jobTimeToPixels(scheduledAt, START_HOUR, hourHeight)
                      const rawHeight = jobDurationToHeight(job.estimated_duration_min, hourHeight)
                      const height = job.status === 'running' ? Math.max(rawHeight, 56) : rawHeight
                      return { job, lane, totalLanes, top, height, id: getJobKey(job) }
                    })
                    const shifted = pushDownForInflated(measured)
                    return measured.map(({ job, lane, totalLanes, top, height, id }) => {
                      const actualTop = shifted.get(id) ?? top
                      if (actualTop < 0 || actualTop > TOTAL_HOURS * hourHeight) return null
                      const selected = trayJob && getJobKey(trayJob) === getJobKey(job)
                      const widthPct = 100 / totalLanes
                      const leftPct = lane * widthPct
                      return (
                        <div
                          key={id}
                          style={{
                            position: 'absolute',
                            top: actualTop,
                            height,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                            zIndex: selected ? 20 : (job.status === 'running' ? 5 : 1),
                          }}
                          className={cn(selected && 'scale-[1.02]')}
                        >
                          <JobBlock
                            job={job}
                            compact={totalLanes > 1}
                            style={{ height: '100%' }}
                            className={cn(selected && 'ring-1 ring-accent-cyan/40')}
                            onClick={() => handleJobClick(job)}
                          />
                        </div>
                      )
                    })
                  })()}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Bottom detail tray */}
      <div
        className={cn(
          'fixed bottom-0 left-0 right-0 z-50 pointer-events-none',
          'max-w-3xl mx-auto'
        )}
      >
        <div
          className={cn(
            'pointer-events-auto bg-bg-secondary border-t border-border rounded-t-2xl',
            'px-5 pb-6 transition-transform duration-300 ease-out',
            'shadow-[0_-4px_30px_rgba(0,0,0,0.5)]',
            'max-h-[50vh] overflow-y-auto',
            trayJob ? 'translate-y-0' : 'translate-y-full'
          )}
        >
          {trayJob && <TrayContent job={trayJob} onClose={() => setTrayJob(null)} onFullDetails={handleFullDetails} />}
        </div>
      </div>
    </div>
  )
}

/** Bottom tray content showing job detail preview */
function TrayContent({ job, onClose, onFullDetails }: {
  job: WorkQueueJob
  onClose: () => void
  onFullDetails: () => void
}) {
  const colour = getJobColour(job)
  const modelShort = getModelShort(job.model_override)
  const time = job.scheduled_at ?? job.next_run_at ?? job.created_at
  const timeStr = formatDateTime(time)

  return (
    <>
      {/* Handle bar */}
      <div className="flex justify-center pt-2.5 pb-2">
        <div className="w-9 h-1 rounded-full bg-text-tertiary" />
      </div>

      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div>
          <div className="text-base font-semibold text-text-primary leading-snug">{job.title}</div>
          <div className="text-[13px] text-text-secondary mt-0.5">{timeStr}</div>
          <div className="flex gap-1.5 mt-1.5 flex-wrap">
            <Badge variant={colour.badge as 'cyan'} className="text-[11px]">{job.status}</Badge>
            {modelShort && (
              <Badge className="text-[11px] bg-accent-blue/10 text-accent-blue">{modelShort}</Badge>
            )}
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-text-tertiary hover:text-text-secondary hover:bg-bg-hover transition-colors"
        >
          <X size={16} />
        </button>
      </div>

      {/* Description */}
      {job.description && (
        <p className="text-[13px] text-text-secondary leading-relaxed mb-3 pb-3 border-b border-border-subtle">
          {job.description}
        </p>
      )}

      {/* Meta grid */}
      <div className="grid grid-cols-2 gap-2.5 text-xs">
        {job.last_run_at && (
          <div>
            <div className="text-text-tertiary font-medium mb-0.5">Last run</div>
            <div className="text-text-secondary">
              {formatDateTime(job.last_run_at)}
            </div>
          </div>
        )}
        {job.next_run_at && (
          <div>
            <div className="text-text-tertiary font-medium mb-0.5">Next run</div>
            <div className="text-text-secondary">
              {formatDateTime(job.next_run_at)}
            </div>
          </div>
        )}
        {job.notify_on_complete && (
          <div>
            <div className="text-text-tertiary font-medium mb-0.5">Notify</div>
            <div className="text-text-secondary">{job.notify_on_complete}</div>
          </div>
        )}
        <div>
          <div className="text-text-tertiary font-medium mb-0.5">Duration</div>
          <div className="text-text-secondary">~{job.estimated_duration_min} min</div>
        </div>
        {job.cron_expression && (
          <div className="col-span-2">
            <div className="text-text-tertiary font-medium mb-0.5">Schedule</div>
            <div className="text-text-secondary">{cronToHuman(job.cron_expression)}</div>
          </div>
        )}
      </div>

      {/* Full details link */}
      <button
        onClick={onFullDetails}
        className="mt-3 w-full py-2.5 text-xs font-medium text-accent-cyan bg-accent-cyan/8 hover:bg-accent-cyan/15 rounded-lg transition-colors text-center"
      >
        View full details &rarr;
      </button>
    </>
  )
}
