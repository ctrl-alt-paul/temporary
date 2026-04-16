/**
 * CalendarPage — responsive calendar container with breakpoint-aware default views.
 *
 * Breakpoint strategy:
 *   <500px  → Day view (single-day agenda cards)
 *   500–768px → 4-Day view (4-column time grid)
 *   >768px → Week view (7-day time grid with side panel)
 *   Month view available across all breakpoints.
 *
 * @module features/calendar/CalendarPage
 */
import { useState, useMemo, useCallback, useRef, useEffect } from 'react'
import { useAvailableViewportHeight } from '@/hooks/useAvailableViewportHeight'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Plus } from 'lucide-react'
import { PageContainer } from '@/components/layout'
import { EmptyState } from '@/components/ui'
import { getUpcoming, getRunningJobs, rerunFailedToday, type WorkQueueJob } from '@/services/WorkQueueService'
import { ScheduleDialog } from '@/components/ui/ScheduleDialog'
import { useViewportClass } from '@/hooks/useMediaQuery'
import { CalendarHeader, type CalendarView } from './CalendarHeader'
import { PulseStrip } from './PulseStrip'
import { DexStatusChip } from '@/features/dex/components/DexStatusChip'
import { RunningNowBand } from './RunningNowBand'
import { ColourLegend } from './ColourLegend'
import { DayView } from './DayView'
import { FourDayView } from './FourDayView'
import { WeekView } from './WeekView'
import { MonthView } from './MonthView'
import { HistoryView } from './HistoryView'
import { JobDetailPanel } from './JobDetailPanel'
import { startOfWeek, endOfWeek, endOfNDays, getWeekDays } from './calendarUtils'

/** Choose default view based on viewport class */
function defaultViewForViewport(vc: 'narrow-mobile' | 'wide-mobile' | 'desktop'): CalendarView {
  if (vc === 'narrow-mobile') return 'day'
  if (vc === 'wide-mobile') return '4day'
  return 'week'
}

/** Compute date anchor for a view — ensures consistent anchor shape per view */
function anchorForView(view: CalendarView, date: Date): Date {
  if (view === 'week') return startOfWeek(date)
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

function getDateRange(view: CalendarView, anchor: Date): [string, string] {
  if (view === 'day') {
    // Fetch 14-day window for day picker strip
    const start = new Date(anchor)
    start.setDate(start.getDate() - 3)
    const end = new Date(anchor)
    end.setDate(end.getDate() + 10)
    end.setHours(23, 59, 59, 999)
    return [start.toISOString(), end.toISOString()]
  }
  if (view === '4day') {
    return [anchor.toISOString(), endOfNDays(anchor, 4).toISOString()]
  }
  if (view === 'week') {
    return [anchor.toISOString(), endOfWeek(anchor).toISOString()]
  }
  // Month: include padding days
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 23, 59, 59)
  first.setDate(first.getDate() - 7)
  last.setDate(last.getDate() + 7)
  return [first.toISOString(), last.toISOString()]
}

export default function CalendarPage() {
  const viewportClass = useViewportClass()
  const hasSetDefault = useRef(false)

  const [view, setView] = useState<CalendarView>(() => defaultViewForViewport(viewportClass))
  const [dateAnchor, setDateAnchor] = useState(() => anchorForView(defaultViewForViewport(viewportClass), new Date()))
  // Legend visible by default on first visit; subsequent visits respect last-toggled state.
  // Stored as 'open' | 'closed' under 'calendar.legend.open' so absence (first visit) → open.
  const [legendOpen, setLegendOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    return window.localStorage.getItem('calendar.legend.open') !== 'closed'
  })

  // Persist legend toggle so user preference survives reloads.
  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem('calendar.legend.open', legendOpen ? 'open' : 'closed')
  }, [legendOpen])

  // Measure chrome (header + pulse + legend + running-band) so the grid can fill
  // the rest of the viewport. Buffer of 90 covers:
  //   PageContainer p-6 bottom padding (24)
  //   WeekView/FourDayView day-headers row (~50)
  //   safety margin against page-scroll (~16)
  // WeekView's own ResizeObserver still measures its scroll body's actual
  // clientHeight and divides by 12 — so any over-budget here just makes the
  // grid a few pixels shorter, never causes a page scrollbar.
  const chromeRef = useRef<HTMLDivElement>(null)
  const bandRef = useRef<HTMLDivElement>(null)
  const chromeRefs = useMemo(() => [chromeRef, bandRef], [])
  const availableHeight = useAvailableViewportHeight(chromeRefs, 90)
  const qc = useQueryClient()
  const [selectedJob, setSelectedJob] = useState<WorkQueueJob | null>(null)
  const [editingJob, setEditingJob] = useState<WorkQueueJob | null>(null)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleTime, setScheduleTime] = useState<Date | undefined>(undefined)

  // On first viewport detection, override default if SSR guess was wrong
  if (!hasSetDefault.current && typeof window !== 'undefined') {
    hasSetDefault.current = true
    const correctDefault = defaultViewForViewport(viewportClass)
    if (view !== correctDefault) {
      // Defer to avoid state update during render
      Promise.resolve().then(() => {
        setView(correctDefault)
        setDateAnchor(anchorForView(correctDefault, new Date()))
      })
    }
  }

  const [rangeStart, rangeEnd] = useMemo(() => getDateRange(view, dateAnchor), [view, dateAnchor])

  const upcomingQ = useQuery({
    queryKey: ['work-queue-upcoming', rangeStart, rangeEnd],
    queryFn: () => getUpcoming(rangeStart, rangeEnd),
    refetchInterval: 10_000,
  })

  const runningQ = useQuery({
    queryKey: ['work-queue-running'],
    queryFn: getRunningJobs,
    refetchInterval: 5_000,
  })

  // Merge running jobs into upcoming (dedupe)
  const allJobs = useMemo(() => {
    const upcoming = upcomingQ.data?.jobs ?? []
    const running = runningQ.data?.jobs ?? []
    const ids = new Set(upcoming.map((j) => j.id))
    return [...upcoming, ...running.filter((j) => !ids.has(j.id))]
  }, [upcomingQ.data, runningQ.data])

  // Date label
  const dateLabel = useMemo(() => {
    const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
    if (view === 'day') {
      return dateAnchor.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    }
    if (view === '4day') {
      const end = new Date(dateAnchor)
      end.setDate(end.getDate() + 3)
      return `${dateAnchor.toLocaleDateString(undefined, opts)} – ${end.toLocaleDateString(undefined, opts)}, ${end.getFullYear()}`
    }
    if (view === 'week') {
      const days = getWeekDays(dateAnchor)
      return `${days[0].toLocaleDateString(undefined, opts)} – ${days[6].toLocaleDateString(undefined, opts)}, ${days[6].getFullYear()}`
    }
    return dateAnchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  }, [view, dateAnchor])

  const navigatePrev = useCallback(() => {
    setDateAnchor((prev) => {
      const d = new Date(prev)
      if (view === 'day') d.setDate(d.getDate() - 1)
      else if (view === '4day') d.setDate(d.getDate() - 4)
      else if (view === 'week') d.setDate(d.getDate() - 7)
      else d.setMonth(d.getMonth() - 1)
      return d
    })
  }, [view])

  const navigateNext = useCallback(() => {
    setDateAnchor((prev) => {
      const d = new Date(prev)
      if (view === 'day') d.setDate(d.getDate() + 1)
      else if (view === '4day') d.setDate(d.getDate() + 4)
      else if (view === 'week') d.setDate(d.getDate() + 7)
      else d.setMonth(d.getMonth() + 1)
      return d
    })
  }, [view])

  const goToday = useCallback(() => {
    setDateAnchor(anchorForView(view, new Date()))
  }, [view])

  const handleViewChange = useCallback((v: CalendarView) => {
    setView(v)
    // Day view always anchors to TODAY when entered (avoids landing on a past
    // Monday after switching from week view). Other views preserve current anchor.
    setDateAnchor(anchorForView(v, v === 'day' ? new Date() : dateAnchor))
  }, [dateAnchor])

  /** DayView callback when user picks a different day in the strip */
  const handleDayChange = useCallback((date: Date) => {
    const d = new Date(date)
    d.setHours(0, 0, 0, 0)
    setDateAnchor(d)
  }, [])

  /** MonthView day click → switch to day view for that date */
  const handleMonthDayClick = useCallback((date: Date) => {
    setView('day')
    setDateAnchor(anchorForView('day', date))
  }, [])

  const onSchedule = useCallback(() => {
    setScheduleTime(undefined)
    setScheduleOpen(true)
  }, [])

  const onScheduleAt = useCallback((date: Date, hour: number) => {
    const t = new Date(date)
    t.setHours(hour, 0, 0, 0)
    setScheduleTime(t)
    setScheduleOpen(true)
  }, [])

  // Day-key passed when the user clicks a failure-heatmap dot in MonthView →
  // jumps to History tab pre-filtered to that day's failed runs.
  const [historyInitialDay, setHistoryInitialDay] = useState<string | null>(null)
  const handleShowDayFailures = useCallback((dateIso: string) => {
    setHistoryInitialDay(dateIso)
    setView('history')
  }, [])
  // Reset the history-day filter when the user manually navigates away from history
  useEffect(() => { if (view !== 'history') setHistoryInitialDay(null) }, [view])

  // Rerun-failed-today — wired to the header button. Confirms then fires the bulk endpoint.
  const rerunMut = useMutation({
    mutationFn: () => rerunFailedToday(),
    onSuccess: (data) => {
      // Refresh anything that watches running/failed counts
      qc.invalidateQueries({ queryKey: ['work-queue-running'] })
      qc.invalidateQueries({ queryKey: ['work-queue-jobs', 'failed'] })
      window.alert(`Re-fired ${data.rerun_count} failed job${data.rerun_count === 1 ? '' : 's'}${data.errors.length > 0 ? ` · ${data.errors.length} error${data.errors.length === 1 ? '' : 's'}` : ''}`)
    },
  })
  const handleRerunFailed = useCallback(() => {
    if (window.confirm('Re-fire every job that failed today?')) rerunMut.mutate()
  }, [rerunMut])

  return (
    <PageContainer>
      <div ref={chromeRef}>
        <CalendarHeader
          view={view}
          onViewChange={handleViewChange}
          dateLabel={dateLabel}
          onPrev={navigatePrev}
          onNext={navigateNext}
          onToday={goToday}
          legendOpen={legendOpen}
          onToggleLegend={() => setLegendOpen(!legendOpen)}
          onSchedule={onSchedule}
          onRerunFailed={handleRerunFailed}
        />

        <div className="flex items-center gap-3">
          <PulseStrip />
          <DexStatusChip />
        </div>
        <ColourLegend open={legendOpen} />
      </div>

      {allJobs.length === 0 && !upcomingQ.isLoading && !runningQ.isLoading ? (
        <EmptyState
          icon={CalendarDays}
          message="Nothing scheduled"
          description='Use "+ Schedule" to queue work, or tell Dex in chat.'
          action={
            <button
              onClick={onSchedule}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-cyan/10 text-accent-cyan text-sm font-medium hover:bg-accent-cyan/20 transition-colors border border-accent-cyan/30"
            >
              <Plus size={16} />
              Schedule
            </button>
          }
        />
      ) : (
        <>
          <div ref={bandRef}>
            <RunningNowBand onSelectJob={setSelectedJob} />
          </div>
          {view === 'day' && (
            <DayView dateAnchor={dateAnchor} jobs={allJobs} onSelectJob={setSelectedJob} onDayChange={handleDayChange} />
          )}
          {view === '4day' && (
            <FourDayView dateAnchor={dateAnchor} jobs={allJobs} onSelectJob={setSelectedJob} onScheduleAt={onScheduleAt} availableHeight={availableHeight} />
          )}
          {view === 'week' && (
            <WeekView dateAnchor={dateAnchor} jobs={allJobs} onSelectJob={setSelectedJob} onScheduleAt={onScheduleAt} availableHeight={availableHeight} />
          )}
          {view === 'month' && (
            <MonthView
              dateAnchor={dateAnchor}
              jobs={allJobs}
              onDayClick={handleMonthDayClick}
              onSelectJob={setSelectedJob}
              onShowDayFailures={handleShowDayFailures}
            />
          )}
          {view === 'history' && (
            <HistoryView onSelectJob={setSelectedJob} initialDateKey={historyInitialDay} availableHeight={availableHeight} />
          )}
        </>
      )}

      <JobDetailPanel job={selectedJob} onClose={() => setSelectedJob(null)} onEditSchedule={(job) => {
        setEditingJob(job)
        setScheduleOpen(true)
      }} />

      <ScheduleDialog
        open={scheduleOpen}
        onClose={() => { setScheduleOpen(false); setEditingJob(null) }}
        defaultTime={editingJob ? (editingJob.scheduled_at ? new Date(editingJob.scheduled_at) : undefined) : scheduleTime}
        defaultType={editingJob?.type as any}
        defaultTitle={editingJob?.title}
        defaultDescription={editingJob?.description ?? undefined}
        defaultProjectId={editingJob?.project_id ?? undefined}
        defaultTaskId={editingJob?.task_id ?? undefined}
        defaultModel={editingJob?.model_override}
        defaultPriority={editingJob?.priority}
        defaultNotify={editingJob?.notify_on_complete ?? undefined}
        defaultBudgetCap={editingJob?.budget_cap_usd ?? undefined}
        defaultDuration={editingJob?.estimated_duration_min}
        defaultCron={editingJob?.cron_expression ?? undefined}
        defaultConfigJson={editingJob?.config_json}
        editJobId={editingJob?.id}
      />
    </PageContainer>
  )
}
