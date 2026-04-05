import { useQuery } from '@tanstack/react-query'
import { getRunningJobs, listJobs, getUpcoming, getCostSummary, type WorkQueueJob } from '@/services/WorkQueueService'

function todayRange(): [string, string] {
  const d = new Date()
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString()
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59).toISOString()
  return [start, end]
}

export function CalendarStats() {
  const runningQ = useQuery({
    queryKey: ['work-queue-running'],
    queryFn: getRunningJobs,
    refetchInterval: 5_000,
  })
  const queuedQ = useQuery({
    queryKey: ['work-queue-jobs', 'queued'],
    queryFn: () => listJobs({ status: 'queued' }),
    refetchInterval: 10_000,
  })
  const upcomingQ = useQuery({
    queryKey: ['work-queue-upcoming'],
    queryFn: () => getUpcoming(),
    refetchInterval: 10_000,
  })
  const [todayStart, todayEnd] = todayRange()
  const costQ = useQuery({
    queryKey: ['work-queue-cost', todayStart],
    queryFn: () => getCostSummary(todayStart, todayEnd),
    refetchInterval: 30_000,
  })

  const running = runningQ.data?.jobs ?? []
  const queued = queuedQ.data?.jobs ?? []
  const upcoming = upcomingQ.data?.jobs ?? []
  const cost = costQ.data?.total ?? 0

  const nextJob: WorkQueueJob | undefined = upcoming
    .filter((j) => j.scheduled_at && new Date(j.scheduled_at) > new Date())
    .sort((a, b) => new Date(a.scheduled_at!).getTime() - new Date(b.scheduled_at!).getTime())[0]

  const nextTime = nextJob?.scheduled_at
    ? new Date(nextJob.scheduled_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '--'

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      {/* Running Now */}
      <div className="relative overflow-hidden rounded-xl bg-bg-secondary border border-border-subtle p-4">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-accent-green to-transparent" />
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-tertiary mb-1.5">
          Running Now
          {running.length > 0 && (
            <span className="w-2 h-2 rounded-full bg-accent-green animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
          )}
        </div>
        <div className="text-2xl font-extrabold text-accent-green" style={{ textShadow: '0 0 20px rgba(52,211,153,0.3)' }}>
          {running.length}
        </div>
        {running[0] && (
          <div className="text-[11px] text-text-tertiary mt-1 truncate">{running[0].title}</div>
        )}
      </div>

      {/* Queued */}
      <div className="relative overflow-hidden rounded-xl bg-bg-secondary border border-border-subtle p-4">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-accent-cyan to-transparent" />
        <div className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary mb-1.5">Queued</div>
        <div className="text-2xl font-extrabold text-accent-cyan" style={{ textShadow: '0 0 20px rgba(34,211,238,0.3)' }}>
          {queued.length}
        </div>
      </div>

      {/* Next Up */}
      <div className="relative overflow-hidden rounded-xl bg-bg-secondary border border-border-subtle p-4">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-accent-purple to-transparent" />
        <div className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary mb-1.5">Next Up</div>
        <div className="text-2xl font-extrabold text-accent-purple" style={{ textShadow: '0 0 20px rgba(167,139,250,0.3)' }}>
          {nextTime}
        </div>
        {nextJob && (
          <div className="text-[11px] text-text-tertiary mt-1 truncate">{nextJob.title}</div>
        )}
      </div>

      {/* Today's Spend */}
      <div className="relative overflow-hidden rounded-xl bg-bg-secondary border border-border-subtle p-4">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-accent-amber to-transparent" />
        <div className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary mb-1.5">Today's Spend</div>
        <div className="text-2xl font-extrabold text-accent-amber" style={{ textShadow: '0 0 20px rgba(251,191,36,0.3)' }}>
          ${cost.toFixed(2)}
        </div>
      </div>
    </div>
  )
}
