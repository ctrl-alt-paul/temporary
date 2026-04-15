import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'
import type { WorkQueueJob } from '@/services/WorkQueueService'
import { getMonthGrid, isToday, getJobTime, getJobColour, getJobKey } from './calendarUtils'

interface MonthViewProps {
  dateAnchor: Date
  jobs: WorkQueueJob[]
  onDayClick: (date: Date) => void
  onSelectJob: (job: WorkQueueJob) => void
}

// Bumped from 3 → 5 per spec 03 §4.4. Cells got taller (140px token) to host them.
const MAX_PILLS = 5
const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function MonthView({ dateAnchor, jobs, onDayClick, onSelectJob }: MonthViewProps) {
  const year = dateAnchor.getFullYear()
  const month = dateAnchor.getMonth()
  const weeks = useMemo(() => getMonthGrid(year, month), [year, month])

  // Group jobs by date string
  const jobsByDate = useMemo(() => {
    const map = new Map<string, WorkQueueJob[]>()
    for (const job of jobs) {
      const d = getJobTime(job)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(job)
    }
    return map
  }, [jobs])

  const getJobsForDay = (date: Date): WorkQueueJob[] => {
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
    return jobsByDate.get(key) ?? []
  }

  // Compute daily spend for completed jobs and the max across the month
  const { dailySpend, maxDailySpend } = useMemo(() => {
    const spend = new Map<string, number>()
    for (const job of jobs) {
      if (job.status !== 'completed' || job.actual_cost_usd <= 0) continue
      const d = getJobTime(job)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      spend.set(key, (spend.get(key) ?? 0) + job.actual_cost_usd)
    }
    let max = 0
    for (const v of spend.values()) { if (v > max) max = v }
    return { dailySpend: spend, maxDailySpend: max }
  }, [jobs])

  return (
    <div className="bg-bg-secondary border border-border-subtle rounded-xl overflow-hidden">
      {/* Day headers */}
      <div className="grid grid-cols-7 border-b border-border-subtle">
        {dayNames.map((name) => (
          <div key={name} className="py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
            {name}
          </div>
        ))}
      </div>

      {/* Weeks */}
      <div className="grid grid-cols-7">
        {weeks.flat().map((day, i) => {
          const isCurrentMonth = day.getMonth() === month
          const today = isToday(day)
          const dayJobs = getJobsForDay(day)
          const overflow = dayJobs.length - MAX_PILLS

          return (
            <div
              key={i}
              onClick={() => onDayClick(day)}
              style={{ minHeight: tokens.spacing.calendarMonthCellMin }}
              className={cn(
                'p-1.5 border-r border-b border-border-subtle cursor-pointer transition-colors flex flex-col',
                'hover:bg-bg-hover',
                !isCurrentMonth && 'opacity-30',
                today && 'bg-accent-cyan/[0.04] border border-accent-cyan/30 shadow-[inset_0_0_20px_rgba(34,211,238,0.06),0_0_12px_rgba(34,211,238,0.08)] z-10',
                '[&:nth-child(7n)]:border-r-0'
              )}
            >
              <span className={cn(
                'text-xs font-semibold mb-1',
                today ? 'text-accent-cyan font-bold' : isCurrentMonth ? 'text-text-secondary' : 'text-text-tertiary'
              )}>
                {day.getDate()}
              </span>

              <div className="flex flex-col gap-0.5 flex-1">
                {dayJobs.slice(0, MAX_PILLS).map((job) => {
                  const colour = getJobColour(job)
                  return (
                    <button
                      key={getJobKey(job)}
                      onClick={(e) => { e.stopPropagation(); onSelectJob(job) }}
                      title={job.title}
                      className={cn(
                        'text-[10px] font-medium px-1.5 py-px rounded-full truncate text-left leading-snug',
                        colour.bg, colour.text
                      )}
                    >
                      {job.status === 'running' && (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent-amber animate-pulse mr-1 align-middle shadow-[0_0_6px_rgba(251,191,36,0.5)]" />
                      )}
                      {job.title}
                    </button>
                  )
                })}
                {overflow > 0 && (
                  <span className="text-[10px] text-text-tertiary font-medium px-1.5">+{overflow} more</span>
                )}
              </div>

              {/* Daily spend mini-bar */}
              {(() => {
                const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`
                const spend = dailySpend.get(key)
                if (!spend || !maxDailySpend) return null
                return (
                  <div className="h-[3px] mt-auto rounded-full bg-bg-tertiary overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent-amber"
                      style={{ width: `${(spend / maxDailySpend) * 100}%` }}
                    />
                  </div>
                )
              })()}
            </div>
          )
        })}
      </div>
    </div>
  )
}
