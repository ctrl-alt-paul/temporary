import { useState, useMemo, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Plus } from 'lucide-react'
import { PageContainer } from '@/components/layout'
import { EmptyState } from '@/components/ui'
import { getUpcoming, getRunningJobs, type WorkQueueJob } from '@/services/WorkQueueService'
import { ScheduleDialog } from '@/components/ui/ScheduleDialog'
import { CalendarHeader, type CalendarView } from './CalendarHeader'
import { CalendarStats } from './CalendarStats'
import { ColourLegend } from './ColourLegend'
import { WeekView } from './WeekView'
import { MonthView } from './MonthView'
import { AgendaView } from './AgendaView'
import { JobDetailPanel } from './JobDetailPanel'
import { startOfWeek, endOfWeek, getWeekDays } from './calendarUtils'

function getDateRange(view: CalendarView, anchor: Date): [string, string] {
  if (view === 'week') {
    return [anchor.toISOString(), endOfWeek(anchor).toISOString()]
  }
  if (view === 'month') {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 23, 59, 59)
    // Include padding days
    first.setDate(first.getDate() - 7)
    last.setDate(last.getDate() + 7)
    return [first.toISOString(), last.toISOString()]
  }
  // Agenda: next 30 days
  const end = new Date(anchor)
  end.setDate(end.getDate() + 30)
  return [new Date().toISOString(), end.toISOString()]
}

export default function CalendarPage() {
  const [view, setView] = useState<CalendarView>('week')
  const [dateAnchor, setDateAnchor] = useState(() => startOfWeek(new Date()))
  const [legendOpen, setLegendOpen] = useState(false)
  const [selectedJob, setSelectedJob] = useState<WorkQueueJob | null>(null)
  const [editingJob, setEditingJob] = useState<WorkQueueJob | null>(null)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleTime, setScheduleTime] = useState<Date | undefined>(undefined)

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
    if (view === 'week') {
      const days = getWeekDays(dateAnchor)
      const first = days[0]
      const last = days[6]
      const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
      return `${first.toLocaleDateString(undefined, opts)} – ${last.toLocaleDateString(undefined, opts)}, ${last.getFullYear()}`
    }
    if (view === 'month') {
      return dateAnchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    }
    return 'Upcoming'
  }, [view, dateAnchor])

  const navigatePrev = useCallback(() => {
    setDateAnchor((prev) => {
      const d = new Date(prev)
      if (view === 'week') d.setDate(d.getDate() - 7)
      else if (view === 'month') d.setMonth(d.getMonth() - 1)
      else d.setDate(d.getDate() - 7)
      return d
    })
  }, [view])

  const navigateNext = useCallback(() => {
    setDateAnchor((prev) => {
      const d = new Date(prev)
      if (view === 'week') d.setDate(d.getDate() + 7)
      else if (view === 'month') d.setMonth(d.getMonth() + 1)
      else d.setDate(d.getDate() + 7)
      return d
    })
  }, [view])

  const goToday = useCallback(() => {
    setDateAnchor(startOfWeek(new Date()))
  }, [])

  const handleViewChange = useCallback((v: CalendarView) => {
    setView(v)
    if (v === 'week') setDateAnchor(startOfWeek(dateAnchor))
  }, [dateAnchor])

  const handleDayClick = useCallback((date: Date) => {
    setView('week')
    setDateAnchor(startOfWeek(date))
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

  return (
    <PageContainer>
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
      />

      <ColourLegend open={legendOpen} />
      <CalendarStats />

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
          {view === 'week' && (
            <WeekView dateAnchor={dateAnchor} jobs={allJobs} onSelectJob={setSelectedJob} onScheduleAt={onScheduleAt} />
          )}
          {view === 'month' && (
            <MonthView dateAnchor={dateAnchor} jobs={allJobs} onDayClick={handleDayClick} onSelectJob={setSelectedJob} />
          )}
          {view === 'agenda' && (
            <AgendaView jobs={allJobs} />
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
        editJobId={editingJob?.id}
      />
    </PageContainer>
  )
}
