/**
 * WeekView — 7-day time grid for desktop (>768px).
 *
 * Full week grid with time rail, drag-and-drop rescheduling, now-line indicator,
 * and hover actions on job blocks. For narrower viewports, use DayView or FourDayView.
 *
 * @module features/calendar/WeekView
 */
import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type WorkQueueJob, updateJob } from '@/services/WorkQueueService'
import { JobBlock } from './JobBlock'
import { formatHour, getWeekDays, isSameDay, isToday, jobTimeToPixels, jobDurationToHeight, getJobTime, getJobKey } from './calendarUtils'

const START_HOUR = 6
const END_HOUR = 23
const HOUR_HEIGHT = 60
const TOTAL_HOURS = END_HOUR - START_HOUR + 1
const DRAGGABLE_STATUSES = new Set(['queued', 'scheduled'])

interface WeekViewProps {
  dateAnchor: Date
  jobs: WorkQueueJob[]
  onSelectJob: (job: WorkQueueJob) => void
  onScheduleAt?: (date: Date, hour: number) => void
  /** Pixels available for the scrollable grid body. When null, falls back to a viewport-relative default. */
  availableHeight?: number | null
}

export function WeekView({ dateAnchor, jobs, onSelectJob, onScheduleAt, availableHeight }: WeekViewProps) {
  const isCoarsePointer = useMediaQuery('(pointer: coarse)')
  const canDrag = !isCoarsePointer
  const days = getWeekDays(dateAnchor)
  const [nowPos, setNowPos] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const nowLineRef = useRef<HTMLDivElement>(null)
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null)

  const qc = useQueryClient()
  const rescheduleMut = useMutation({
    mutationFn: ({ jobId, scheduled_at }: { jobId: string; scheduled_at: string }) =>
      updateJob(jobId, { scheduled_at }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['work-queue-running'] })
      qc.invalidateQueries({ queryKey: ['work-queue-upcoming'] })
      qc.invalidateQueries({ queryKey: ['work-queue-jobs'] })
    },
  })

  // Snap to 15-min increments from a pixel Y offset within a day column
  const snapToTime = useCallback((day: Date, yInColumn: number): Date => {
    const totalMin = Math.max(0, (yInColumn / HOUR_HEIGHT) * 60) + START_HOUR * 60
    const snapped = Math.round(totalMin / 15) * 15
    const hours = Math.floor(snapped / 60)
    const mins = snapped % 60
    const d = new Date(day)
    d.setHours(hours, mins, 0, 0)
    return d
  }, [])

  const handleDragStart = useCallback((e: React.DragEvent, job: WorkQueueJob) => {
    if (!canDrag || !DRAGGABLE_STATUSES.has(job.status)) { e.preventDefault(); return }
    e.dataTransfer.setData('text/plain', job.id)
    e.dataTransfer.effectAllowed = 'move'
    ;(e.currentTarget as HTMLElement).style.opacity = '0.4'
  }, [canDrag])

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    ;(e.currentTarget as HTMLElement).style.opacity = '1'
    setDragOverSlot(null)
  }, [])

  const handleDragOver = useCallback((e: React.DragEvent, dayIdx: number, hourIdx: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOverSlot(`${dayIdx}-${hourIdx}`)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent, day: Date, columnEl: HTMLElement) => {
    e.preventDefault()
    setDragOverSlot(null)
    const jobId = e.dataTransfer.getData('text/plain')
    if (!jobId) return
    const rect = columnEl.getBoundingClientRect()
    const y = e.clientY - rect.top + (columnEl.closest('.overflow-y-auto')?.scrollTop ?? 0)
    const newTime = snapToTime(day, y)
    rescheduleMut.mutate({ jobId, scheduled_at: newTime.toISOString() })
  }, [snapToTime, rescheduleMut])

  // Now line position
  useEffect(() => {
    const update = () => {
      const now = new Date()
      const hours = now.getHours() + now.getMinutes() / 60
      setNowPos((hours - START_HOUR) * HOUR_HEIGHT)
    }
    update()
    const iv = setInterval(update, 60_000)
    return () => clearInterval(iv)
  }, [])

  // Auto-scroll to now line on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      nowLineRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }, 100)
    return () => clearTimeout(timer)
  }, [])

  // Group jobs by day
  const jobsByDay = useMemo(() => {
    const map = new Map<number, WorkQueueJob[]>()
    for (const day of days) {
      map.set(day.getTime(), [])
    }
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

  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

  return (
    <div>
      <div className="bg-bg-secondary border border-border-subtle rounded-xl overflow-hidden">
        {/* Column headers */}
        <div className="grid border-b border-border" style={{ gridTemplateColumns: `52px repeat(7, 1fr)` }}>
          <div className="p-3 border-r border-border-subtle" />
          {days.map((day, i) => {
            const today = isToday(day)
            return (
              <div
                key={i}
                className={cn(
                  'px-2 py-3 text-center border-r border-border-subtle last:border-r-0 text-xs',
                  today ? 'text-accent-cyan bg-accent-cyan/[0.04]' : 'text-text-secondary'
                )}
              >
                <div className="font-semibold">{dayNames[days.indexOf(day)]}</div>
                <div className={cn('text-[11px]', today ? 'text-accent-cyan/70' : 'text-text-tertiary')}>
                  {day.getDate()} {day.toLocaleString('default', { month: 'short' })}
                </div>
              </div>
            )
          })}
        </div>

        {/* Grid body — height set dynamically by useAvailableViewportHeight in CalendarPage. Fallback used pre-measurement. */}
        <div ref={scrollRef} className="overflow-y-auto" style={{ maxHeight: availableHeight != null ? `${availableHeight}px` : 'calc(100vh - 320px)' }}>
          <div className="grid relative" style={{ gridTemplateColumns: '52px repeat(7, 1fr)' }}>
            {/* Time column */}
            <div className="border-r border-border-subtle">
              {Array.from({ length: TOTAL_HOURS }, (_, i) => (
                <div key={i} className="h-[60px] px-1.5 pt-1 text-[10px] font-medium text-text-tertiary text-right leading-none">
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
                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
                  onDragLeave={() => setDragOverSlot(null)}
                  onDrop={(e) => handleDrop(e, day, e.currentTarget as HTMLElement)}
                >
                  {/* Hour lines */}
                  {Array.from({ length: TOTAL_HOURS }, (_, i) => (
                    <div
                      key={i}
                      className={cn(
                        'h-[60px] border-b border-border-subtle cursor-pointer hover:bg-bg-hover/30 transition-colors',
                        dragOverSlot === `${dayIdx}-${i}` && 'bg-accent-cyan/10 border-accent-cyan/30'
                      )}
                      onClick={() => onScheduleAt?.(day, START_HOUR + i)}
                      onDragOver={(e) => handleDragOver(e, dayIdx, i)}
                    />
                  ))}

                  {/* Now line */}
                  {today && nowPos >= 0 && nowPos <= TOTAL_HOURS * HOUR_HEIGHT && (
                    <div
                      ref={nowLineRef}
                      className="absolute left-0 right-0 h-0.5 bg-accent-cyan z-10"
                      style={{ top: nowPos, boxShadow: '0 0 8px rgba(34,211,238,0.4)' }}
                    >
                      <div className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full bg-accent-cyan shadow-[0_0_6px_rgba(34,211,238,0.6)]" />
                    </div>
                  )}

                  {/* Job blocks */}
                  {dayJobs.map((job) => {
                    const scheduledAt = job.scheduled_at ?? job.next_run_at ?? job.created_at
                    const top = jobTimeToPixels(scheduledAt, START_HOUR)
                    const height = jobDurationToHeight(job.estimated_duration_min)
                    if (top < 0 || top > TOTAL_HOURS * HOUR_HEIGHT) return null
                    const isDraggable = canDrag && !job._virtual && DRAGGABLE_STATUSES.has(job.status)
                    return (
                      <div
                        key={getJobKey(job)}
                        draggable={isDraggable}
                        onDragStart={(e) => handleDragStart(e, job)}
                        onDragEnd={handleDragEnd}
                        style={{ position: 'absolute', top, height, left: 4, right: 4 }}
                        className={isDraggable ? 'cursor-grab active:cursor-grabbing' : undefined}
                      >
                        <JobBlock
                          job={job}
                          style={{ height: '100%' }}
                          onClick={() => onSelectJob(job)}
                        />
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
