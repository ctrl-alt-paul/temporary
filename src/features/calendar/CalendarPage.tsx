import { useState, useMemo, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageContainer } from '@/components/layout'
import { getUpcoming, getRunningJobs, type WorkQueueJob } from '@/services/WorkQueueService'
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
      />

      <ColourLegend open={legendOpen} />
      <CalendarStats />

      {view === 'week' && (
        <WeekView dateAnchor={dateAnchor} jobs={allJobs} onSelectJob={setSelectedJob} />
      )}
      {view === 'month' && (
        <MonthView dateAnchor={dateAnchor} jobs={allJobs} onDayClick={handleDayClick} onSelectJob={setSelectedJob} />
      )}
      {view === 'agenda' && (
        <AgendaView jobs={allJobs} />
      )}

      <JobDetailPanel job={selectedJob} onClose={() => setSelectedJob(null)} />
    </PageContainer>
  )
}
