/**
 * CalendarWidget — 7-day strip + today's activity for the CEO dashboard.
 */
import { useState, useMemo, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus, Clock, CheckCircle2 } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardContent, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import { getUpcoming, getRunningJobs, getCostSummary, type WorkQueueJob } from '@/services/WorkQueueService'
import { ScheduleDialog } from '@/components/ui/ScheduleDialog'

const JOB_TYPE_COLORS: Record<string, string> = {
  task: 'bg-accent-cyan',
  pipeline: 'bg-accent-purple',
  scan: 'bg-accent-blue',
  general: 'bg-accent-green',
  generate_tasks: 'bg-accent-yellow',
}

function isToday(d: Date): boolean {
  const now = new Date()
  return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
}

export function CalendarWidget() {
  const navigate = useNavigate()
  const [scheduleOpen, setScheduleOpen] = useState(false)

  // 7-day range from today
  const { start, end, days } = useMemo(() => {
    const s = new Date()
    s.setHours(0, 0, 0, 0)
    const e = new Date(s)
    e.setDate(e.getDate() + 7)
    const dd: Date[] = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(s)
      d.setDate(d.getDate() + i)
      dd.push(d)
    }
    return { start: s.toISOString(), end: e.toISOString(), days: dd }
  }, [])

  const upcomingQ = useQuery({
    queryKey: ['widget-upcoming', start, end],
    queryFn: () => getUpcoming(start, end),
    refetchInterval: 30_000,
  })

  const runningQ = useQuery({
    queryKey: ['work-queue-running'],
    queryFn: getRunningJobs,
    refetchInterval: 5_000,
  })

  const todayStart = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString() }, [])
  const todayEnd = useMemo(() => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.toISOString() }, [])
  const costQ = useQuery({
    queryKey: ['widget-cost', todayStart, todayEnd],
    queryFn: () => getCostSummary(todayStart, todayEnd),
    refetchInterval: 60_000,
  })

  const jobs = upcomingQ.data?.jobs ?? []
  const running = runningQ.data?.jobs ?? []

  // Jobs by day
  const jobsByDay = useMemo(() => {
    const map = new Map<string, WorkQueueJob[]>()
    for (const j of jobs) {
      const d = new Date(j.scheduled_at ?? j.created_at)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(j)
    }
    return map
  }, [jobs])

  const getJobsForDay = (d: Date) => {
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
    return jobsByDay.get(key) ?? []
  }

  // Today stats
  const todayJobs = getJobsForDay(new Date())
  const completedToday = todayJobs.filter(j => j.status === 'completed').length
  const todaySpend = costQ.data?.total ?? 0

  // Next up (first upcoming non-running job)
  const runningIds = new Set(running.map(j => j.id))
  const nextUp = jobs.find(j => !runningIds.has(j.id) && (j.status === 'queued' || j.status === 'scheduled'))

  return (
    <>
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2">
              <span>Upcoming Schedule</span>
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setScheduleOpen(true)}
              className="text-[10px] h-7 px-2">
              <Plus className="w-3 h-3 mr-1" /> Schedule
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          {/* 7-day strip */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {days.map((d, i) => {
              const dayJobs = getJobsForDay(d)
              const today = isToday(d)
              const types = [...new Set(dayJobs.map(j => j.type))]
              return (
                <button key={i} type="button" onClick={() => navigate('/calendar')}
                  className={`flex flex-col items-center gap-1 px-2 py-2 rounded-lg min-w-[52px] transition-all ${
                    today
                      ? 'bg-accent-cyan/10 border border-accent-cyan/40 shadow-[0_0_8px_rgba(0,255,255,0.1)]'
                      : 'bg-bg-tertiary border border-transparent hover:border-border'
                  }`}>
                  <span className={`text-[10px] font-medium ${today ? 'text-accent-cyan' : 'text-text-tertiary'}`}>
                    {d.toLocaleDateString(undefined, { weekday: 'short' })}
                  </span>
                  <span className={`text-sm font-semibold ${today ? 'text-accent-cyan' : 'text-text-primary'}`}>
                    {d.getDate()}
                  </span>
                  {dayJobs.length > 0 && (
                    <div className="flex gap-0.5">
                      {types.slice(0, 3).map(t => (
                        <div key={t} className={`w-1.5 h-1.5 rounded-full ${JOB_TYPE_COLORS[t] ?? 'bg-text-tertiary'}`} />
                      ))}
                    </div>
                  )}
                  {dayJobs.length > 0 && (
                    <span className="text-[9px] text-text-tertiary">{dayJobs.length}</span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Today's activity */}
          <div className="space-y-2 pt-1 border-t border-border">
            {/* Running now */}
            {running.length > 0 && running.map(j => (
              <div key={j.id} className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-amber opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-accent-amber" />
                </span>
                <span className="text-xs text-text-primary truncate flex-1">{j.title}</span>
                {j.model_override && <Badge variant="cyan" className="text-[9px]">{j.model_override.split('/').pop()}</Badge>}
                <RunningTimer startedAt={j.last_run_at ?? j.updated_at} />
              </div>
            ))}

            {/* Up next */}
            {running.length === 0 && nextUp && (
              <div className="flex items-center gap-2">
                <Clock className="w-3 h-3 text-text-tertiary" />
                <span className="text-xs text-text-secondary truncate flex-1">
                  Next: {nextUp.title}
                </span>
                <span className="text-[10px] text-text-tertiary">
                  {new Date(nextUp.scheduled_at ?? nextUp.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
            )}

            {/* Completed today */}
            <div className="flex items-center gap-2 text-xs text-text-tertiary">
              <CheckCircle2 className="w-3 h-3" />
              <span>{completedToday} job{completedToday !== 1 ? 's' : ''} completed</span>
              {todaySpend > 0 && <span>· ${todaySpend.toFixed(2)} spent</span>}
            </div>
          </div>
        </CardContent>
      </Card>

      <ScheduleDialog open={scheduleOpen} onClose={() => setScheduleOpen(false)} />
    </>
  )
}

function RunningTimer({ startedAt }: { startedAt: string }) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 1000)
    return () => clearInterval(id)
  }, [])
  const elapsed = Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000)
  const mins = Math.floor(elapsed / 60)
  const secs = elapsed % 60
  void tick // used for re-render
  return (
    <span className="text-[10px] text-accent-amber font-mono tabular-nums">
      {mins}:{String(secs).padStart(2, '0')}
    </span>
  )
}
