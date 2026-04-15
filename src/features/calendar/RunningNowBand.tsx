/**
 * RunningNowBand — pinned strip above the calendar grid showing currently-
 * running jobs as live cards. Auto-collapses (0px) when nothing is running.
 *
 * Per spec 03 §5: up to 5 cards visible, "+N more" drawer for overflow.
 * Each card carries agent icon, title, elapsed time (live tick), project dot,
 * and inline Logs/Stop actions.
 *
 * Subscribes to the same getRunningJobs query the rest of the calendar uses
 * — React Query dedupes, so no duplicate fetches.
 *
 * @module features/calendar/RunningNowBand
 */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, FileText, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useElapsedTime } from '@/hooks/useElapsedTime'
import { AgentIcon, type AgentKey } from '@/components/ui/AgentIcon'
import { ProjectPill } from '@/components/ui/ProjectPill'
import { type WorkQueueJob, getRunningJobs, stopJob } from '@/services/WorkQueueService'

const MAX_VISIBLE = 5

interface RunningNowBandProps {
  /** Click handler when user selects a running card — typically opens the detail panel. */
  onSelectJob?: (job: WorkQueueJob) => void
}

export function RunningNowBand({ onSelectJob }: RunningNowBandProps): JSX.Element | null {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const runningQ = useQuery({
    queryKey: ['work-queue-running'],
    queryFn: getRunningJobs,
    refetchInterval: 5_000,
  })

  const jobs = runningQ.data?.jobs ?? []
  // Auto-collapse when nothing is running — band takes 0 space
  if (jobs.length === 0) return null

  const visible = jobs.slice(0, MAX_VISIBLE)
  const overflow = jobs.length - MAX_VISIBLE

  return (
    <div className="mb-3">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary">Running now</span>
        <span className="w-1.5 h-1.5 rounded-full bg-accent-amber animate-pulse shadow-[0_0_6px_rgba(255,170,0,0.6)]" />
        <span className="text-[10px] text-text-tertiary">({jobs.length})</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {visible.map((job) => (
          <RunningCard key={job.id} job={job} onClick={() => onSelectJob?.(job)} />
        ))}
        {overflow > 0 && (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="shrink-0 self-stretch flex items-center gap-1 px-3 rounded-lg bg-bg-secondary border border-border-subtle text-[11px] text-text-secondary hover:bg-bg-hover hover:text-text-primary"
            aria-label={`Show ${overflow} more running jobs`}
          >
            +{overflow} more
            <ChevronDown size={12} />
          </button>
        )}
      </div>

      {drawerOpen && (
        <div className="mt-2 p-2 rounded-lg bg-bg-secondary border border-border-subtle">
          <div className="flex flex-wrap gap-2">
            {jobs.slice(MAX_VISIBLE).map((job) => (
              <RunningCard key={job.id} job={job} onClick={() => onSelectJob?.(job)} />
            ))}
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="mt-2 text-[10px] text-text-tertiary hover:text-text-primary"
          >
            Hide
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Individual running-job card. Shows agent icon, title, project dot, ticking
 * elapsed time, and Stop action. Click anywhere outside actions opens detail.
 */
function RunningCard({ job, onClick }: { job: WorkQueueJob; onClick: () => void }): JSX.Element {
  const qc = useQueryClient()
  const stopMut = useMutation({
    mutationFn: () => stopJob(job.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['work-queue-running'] }),
  })
  const elapsed = useElapsedTime(job.last_run_at, true)
  // Phase A: agent attribution not yet stored on jobs — generic icon for now.
  const agentKey: AgentKey | null = null

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onClick() }}
      className={cn(
        'shrink-0 w-[260px] flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer',
        'bg-accent-amber/8 border border-accent-amber/40 neon-glow-running',
        'hover:bg-accent-amber/12 transition-colors'
      )}
    >
      <AgentIcon agent={agentKey} size={14} />
      <div className="flex-1 min-w-0">
        <div className="text-[12px] font-semibold text-text-primary truncate" title={job.title}>{job.title}</div>
        <div className="flex items-center gap-2 mt-0.5">
          <ProjectPill projectId={job.project_id} variant="dot" />
          {elapsed && (
            <span className="text-[10px] font-mono tabular-nums text-accent-amber/90">{elapsed}</span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onClick() }}
          title="View logs"
          aria-label="View logs"
          className="w-6 h-6 flex items-center justify-center rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover"
        >
          <FileText size={11} />
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); stopMut.mutate() }}
          disabled={stopMut.isPending}
          title="Stop"
          aria-label="Stop job"
          className="w-6 h-6 flex items-center justify-center rounded text-accent-red hover:bg-accent-red/10 disabled:opacity-50"
        >
          <Square size={11} className="fill-current" />
        </button>
      </div>
    </div>
  )
}
