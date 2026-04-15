import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, DollarSign } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'
import { getMonthOverlays, type WorkQueueJob } from '@/services/WorkQueueService'
import { getMonthGrid, isToday, getJobTime, getJobColour, getJobKey } from './calendarUtils'

interface MonthViewProps {
  dateAnchor: Date
  jobs: WorkQueueJob[]
  onDayClick: (date: Date) => void
  onSelectJob: (job: WorkQueueJob) => void
  /** When supplied, clicking a failure dot navigates to History tab pre-filtered to that day. */
  onShowDayFailures?: (dateIso: string) => void
}

// Bumped from 3 → 5 per spec 03 §4.4. Cells got taller (140px token) to host them.
const MAX_PILLS = 5
const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Brisbane-local YYYY-MM-DD key for a Date — matches backend's overlay key shape. */
const TZ_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit' })
function tzDayKey(d: Date): string { return TZ_FMT.format(d) }

/** Pick the cost-tint token for a day's spend relative to the month's daily average. */
function costTintFor(spend: number, dailyAvg: number): string {
  if (!spend || !dailyAvg) return tokens.colors.calendar.costNone
  const ratio = spend / dailyAvg
  if (ratio < 0.5) return tokens.colors.calendar.costLow
  if (ratio < 1.0) return tokens.colors.calendar.costMid
  if (ratio < 2.0) return tokens.colors.calendar.costHigh
  return tokens.colors.calendar.costPeak
}

export function MonthView({ dateAnchor, jobs, onDayClick, onSelectJob, onShowDayFailures }: MonthViewProps) {
  const year = dateAnchor.getFullYear()
  const month = dateAnchor.getMonth()
  const weeks = useMemo(() => getMonthGrid(year, month), [year, month])

  // Overlay toggles — persisted in localStorage. Both default ON; user can hide either independently.
  const [showFailures, setShowFailures] = useState<boolean>(() => typeof window !== 'undefined' ? window.localStorage.getItem('calendar.month.failures') !== 'off' : true)
  const [showCostTint, setShowCostTint] = useState<boolean>(() => typeof window !== 'undefined' ? window.localStorage.getItem('calendar.month.cost') !== 'off' : true)
  useEffect(() => { if (typeof window !== 'undefined') window.localStorage.setItem('calendar.month.failures', showFailures ? 'on' : 'off') }, [showFailures])
  useEffect(() => { if (typeof window !== 'undefined') window.localStorage.setItem('calendar.month.cost', showCostTint ? 'on' : 'off') }, [showCostTint])

  // Per-day overlay data (failure counts + cost totals) keyed by YYYY-MM-DD in Brisbane TZ.
  const overlaysQ = useQuery({
    queryKey: ['work-queue-month-overlays', year, month + 1],
    queryFn: () => getMonthOverlays(year, month + 1),
    refetchInterval: 30_000,
  })
  const overlayDays = overlaysQ.data?.days ?? {}
  const dailyAvg = overlaysQ.data?.daily_avg_usd ?? 0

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
      {/* Overlay toggle bar — failure heatmap + cost tint can each be hidden independently */}
      <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-b border-border-subtle text-[11px]">
        <OverlayToggle
          icon={<AlertCircle size={11} />}
          label="Failures"
          active={showFailures}
          onClick={() => setShowFailures(v => !v)}
          tone="text-accent-red"
        />
        <OverlayToggle
          icon={<DollarSign size={11} />}
          label="Cost"
          active={showCostTint}
          onClick={() => setShowCostTint(v => !v)}
          tone="text-accent-amber"
        />
      </div>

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

          // Overlay data for this cell — null if backend hasn't shipped data for the day
          const overlayKey = tzDayKey(day)
          const overlay = overlayDays[overlayKey]
          const costBg = showCostTint ? costTintFor(overlay?.cost_usd_total ?? 0, dailyAvg) : tokens.colors.calendar.costNone

          return (
            <div
              key={i}
              onClick={() => onDayClick(day)}
              style={{
                minHeight: tokens.spacing.calendarMonthCellMin,
                backgroundColor: costBg !== 'transparent' ? costBg : undefined,
              }}
              className={cn(
                'relative p-1.5 border-r border-b border-border-subtle cursor-pointer transition-colors flex flex-col',
                'hover:bg-bg-hover',
                !isCurrentMonth && 'opacity-30',
                today && 'bg-accent-cyan/[0.04] border border-accent-cyan/30 shadow-[inset_0_0_20px_rgba(34,211,238,0.06),0_0_12px_rgba(34,211,238,0.08)] z-10',
                '[&:nth-child(7n)]:border-r-0'
              )}
            >
              {/* Failure heatmap dot — top-right corner. Click navigates to History
                  pre-filtered to this day. Tooltip shows the count. */}
              {showFailures && overlay && overlay.failed_count > 0 && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onShowDayFailures?.(overlayKey) }}
                  title={`${overlay.failed_count} failure${overlay.failed_count === 1 ? '' : 's'} — click to view`}
                  aria-label={`${overlay.failed_count} failures on ${overlayKey}`}
                  className="absolute top-1 right-1 rounded-full bg-accent-red shadow-[0_0_6px_rgba(255,51,85,0.6)] hover:scale-125 transition-transform"
                  style={{ width: tokens.spacing.indicatorSm, height: tokens.spacing.indicatorSm }}
                />
              )}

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

/** Compact pill-style toggle for the month-view overlay bar. */
function OverlayToggle({ icon, label, active, onClick, tone }: {
  icon: React.ReactNode
  label: string
  active: boolean
  onClick: () => void
  tone: string
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={`${active ? 'Hide' : 'Show'} ${label.toLowerCase()} overlay`}
      className={cn(
        'inline-flex items-center gap-1 px-2 py-1 rounded-full border transition-colors',
        active
          ? cn('border-border bg-bg-tertiary', tone)
          : 'border-border-subtle bg-transparent text-text-tertiary hover:text-text-secondary hover:bg-bg-hover',
      )}
    >
      {icon}
      <span className="font-medium">{label}</span>
    </button>
  )
}
