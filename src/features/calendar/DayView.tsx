/**
 * DayView — single-day agenda with horizontal day picker.
 *
 * Default view for narrow-mobile (<500px). Shows full-width stacked job cards
 * with inline-expandable details, solving the mobile readability problem where
 * a 7-day grid cramped job titles into unreadable fragments.
 *
 * @module features/calendar/DayView
 */
import { useState, useMemo, useRef, useEffect } from 'react'
import { RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { WorkQueueJob } from '@/services/WorkQueueService'
import {
  getDayPickerRange,
  isSameDay,
  getJobTime,
  getJobColour,
  getJobKey,
  getModelShort,
} from './calendarUtils'

interface DayViewProps {
  /** The currently selected day */
  dateAnchor: Date
  jobs: WorkQueueJob[]
  onSelectJob: (job: WorkQueueJob) => void
  /** Called when user picks a different day in the strip */
  onDayChange: (date: Date) => void
}

const DAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export function DayView({ dateAnchor, jobs, onSelectJob, onDayChange }: DayViewProps) {
  const [expandedJob, setExpandedJob] = useState<string | null>(null)
  const pickerRef = useRef<HTMLDivElement>(null)

  const pickerDays = useMemo(() => getDayPickerRange(dateAnchor), [dateAnchor])

  const dayJobs = useMemo(() => {
    const filtered = jobs
      .filter((j) => isSameDay(getJobTime(j), dateAnchor))
      .sort((a, b) => getJobTime(a).getTime() - getJobTime(b).getTime())
    return filtered
  }, [jobs, dateAnchor])

  const runningCount = dayJobs.filter((j) => j.status === 'running').length
  const warningCount = dayJobs.filter((j) => j.status === 'failed' || j.status === 'paused').length

  // Scroll active pill into view on mount / day change
  useEffect(() => {
    const el = pickerRef.current?.querySelector('[data-active="true"]')
    el?.scrollIntoView({ inline: 'center', behavior: 'smooth' })
  }, [dateAnchor])

  const dateStr = `${DAY_FULL[dateAnchor.getDay()]}, ${MONTH_NAMES[dateAnchor.getMonth()]} ${dateAnchor.getDate()}`

  return (
    <div>
      {/* Horizontal day picker */}
      <div className="border-b border-border-subtle py-2.5">
        <div
          ref={pickerRef}
          className="flex gap-1.5 overflow-x-auto px-4 scrollbar-none"
          style={{ scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch' }}
        >
          {pickerDays.map((day) => {
            const active = isSameDay(day, dateAnchor)
            const hasJobs = jobs.some((j) => isSameDay(getJobTime(j), day))
            return (
              <button
                key={day.toISOString()}
                data-active={active}
                onClick={() => onDayChange(day)}
                className={cn(
                  'flex flex-col items-center gap-1 px-3.5 py-2 rounded-lg flex-shrink-0 transition-all',
                  'border min-w-[52px]',
                  active
                    ? 'bg-accent-cyan/10 border-accent-cyan/40 shadow-[0_0_16px_rgba(0,240,255,0.12)]'
                    : 'bg-bg-secondary border-border-subtle hover:bg-bg-hover hover:border-border',
                  { 'scroll-snap-align': 'center' }
                )}
                style={{ scrollSnapAlign: 'center' }}
              >
                <span className={cn(
                  'text-[11px] font-medium uppercase tracking-wide',
                  active ? 'text-accent-cyan' : 'text-text-secondary'
                )}>
                  {DAY_ABBR[day.getDay()]}
                </span>
                <span className={cn(
                  'text-lg font-semibold leading-none',
                  active ? 'text-text-primary' : 'text-text-primary'
                )}>
                  {day.getDate()}
                </span>
                <span className={cn(
                  'w-1 h-1 rounded-full transition-colors',
                  active && hasJobs ? 'bg-accent-cyan shadow-[0_0_6px_theme(colors.accent.cyan)]' : hasJobs ? 'text-text-tertiary bg-text-tertiary' : 'bg-transparent'
                )} />
              </button>
            )
          })}
        </div>
      </div>

      {/* Day summary */}
      <div className="px-4 py-3 border-b border-border-subtle">
        <div className="text-base font-semibold text-text-primary">{dateStr}</div>
        <div className="flex flex-wrap items-center gap-1 text-xs text-text-secondary mt-1">
          <span>{dayJobs.length} job{dayJobs.length !== 1 ? 's' : ''} scheduled</span>
          {runningCount > 0 && (
            <>
              <span className="text-text-tertiary">&middot;</span>
              <span className="text-accent-green">{runningCount} running</span>
            </>
          )}
          {warningCount > 0 && (
            <>
              <span className="text-text-tertiary">&middot;</span>
              <span className="text-accent-amber">{warningCount} needs attention</span>
            </>
          )}
        </div>
      </div>

      {/* Job cards */}
      <div className="px-4 py-2 space-y-2">
        {dayJobs.length === 0 && (
          <div className="text-center py-12 text-text-tertiary text-sm">
            No jobs scheduled for this day
          </div>
        )}

        {dayJobs.map((job) => (
          <DayJobCard
            key={getJobKey(job)}
            job={job}
            expanded={expandedJob === getJobKey(job)}
            onToggleExpand={() => setExpandedJob(expandedJob === getJobKey(job) ? null : getJobKey(job))}
            onSelect={() => onSelectJob(job)}
          />
        ))}
      </div>
    </div>
  )
}

/** Full-width job card with expandable inline details */
function DayJobCard({ job, expanded, onToggleExpand, onSelect }: {
  job: WorkQueueJob
  expanded: boolean
  onToggleExpand: () => void
  onSelect: () => void
}) {
  const colour = getJobColour(job)
  const modelShort = getModelShort(job.model_override)
  const time = new Date(job.scheduled_at ?? job.next_run_at ?? job.created_at)
  const timeStr = time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const isWarning = job.status === 'failed' || job.status === 'paused'

  return (
    <div
      className={cn(
        'bg-bg-secondary border border-border rounded-lg relative overflow-hidden cursor-pointer transition-all',
        `border-l-[3px] ${colour.border}`,
        expanded && 'bg-bg-hover border-border',
        isWarning && 'animate-pulse',
        job._virtual && 'border-dashed opacity-60'
      )}
      onClick={onToggleExpand}
    >
      <div className="px-3.5 py-3">
        {/* Top row: time + content */}
        <div className="flex items-start gap-3">
          <span className="text-sm font-semibold text-text-secondary min-w-[44px] tabular-nums pt-px">
            {timeStr}
          </span>
          <div className="flex-1 min-w-0">
            <div className="text-[15px] font-medium text-text-primary leading-snug mb-2">
              {job.title}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={colour.badge as 'cyan'} dot className="text-[11px]">
                {job.status === 'running' && (
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent-green shadow-[0_0_6px_theme(colors.accent.green)] animate-pulse mr-1" />
                )}
                {job.status}
              </Badge>
              {modelShort && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-accent-purple/10 text-accent-purple">
                  {modelShort}
                </span>
              )}
              {job.schedule_type === 'recurring' && (
                <RefreshCw size={11} className="text-text-tertiary" />
              )}
              {job.notify_on_complete && job.notify_on_complete !== 'dashboard' && (
                <span className="text-[11px] text-text-tertiary flex items-center gap-0.5">
                  <span className="text-[10px]">&rarr;</span>
                  {job.notify_on_complete === 'both' ? 'Telegram' : job.notify_on_complete}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Expanded details */}
        <div
          className={cn(
            'overflow-hidden transition-all duration-300',
            expanded ? 'max-h-40 opacity-100 mt-3' : 'max-h-0 opacity-0 mt-0'
          )}
        >
          <div className="pl-[56px] border-t border-border-subtle pt-2.5">
            {job.description && (
              <p className="text-[13px] text-text-secondary leading-relaxed mb-2">
                {job.description}
              </p>
            )}
            <div className="flex gap-4 text-xs">
              {job.last_run_at && (
                <span className="text-text-tertiary">
                  <span className="text-text-tertiary">Last: </span>
                  <span className="text-text-secondary">
                    {new Date(job.last_run_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </span>
                </span>
              )}
              {job.next_run_at && (
                <span className="text-text-tertiary">
                  <span className="text-text-tertiary">Next: </span>
                  <span className="text-text-secondary">
                    {new Date(job.next_run_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </span>
                </span>
              )}
            </div>
            <button
              className="mt-2 text-xs text-accent-cyan hover:text-accent-cyan/80 transition-colors"
              onClick={(e) => { e.stopPropagation(); onSelect() }}
            >
              View full details &rarr;
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
