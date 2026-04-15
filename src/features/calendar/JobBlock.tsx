/**
 * JobBlock — calendar grid representation of a work_queue job.
 *
 * Visual encoding (spec 03 §6):
 *   - Status drives fill + border + glow via getStatusFill()
 *   - Agent icon top-left (Phase A: generic fallback when no attribution)
 *   - Title 13px bold, 2-line clamp, native tooltip on overflow
 *   - Time row: model badge + recurring marker + project dot + elapsed
 *   - Cost chip top-right (running shows budget cap as estimate; completed
 *     shows actual + delta colour)
 *   - Progress bar at bottom for running jobs
 *   - Hover (desktop) reveals action row at bottom
 *
 * @module features/calendar/JobBlock
 */
import { useState, useEffect, useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Play, Pause, Square, X, RotateCcw, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { useElapsedTime } from '@/hooks/useElapsedTime'
import { elapsedSeconds, formatDuration } from '@/utils/duration'
import { AgentIcon, type AgentKey } from '@/components/ui/AgentIcon'
import { ProjectPill } from '@/components/ui/ProjectPill'
import { getStatusFill, type JobStatus } from '@/components/ui/StatusFill'
import { type WorkQueueJob, runJobNow, pauseJob, resumeJob, stopJob, deleteJob } from '@/services/WorkQueueService'
import { getModelShort } from './calendarUtils'

interface JobBlockProps {
  job: WorkQueueJob
  style?: React.CSSProperties
  className?: string
  onClick?: () => void
  /** Compact mode hides secondary rows (model badge, elapsed) for tight slots. */
  compact?: boolean
}

/**
 * Resolve the visible status for a job, mapping system jobs to their own bucket
 * so they get distinct styling instead of inheriting their backing status.
 */
function visibleStatus(job: WorkQueueJob): JobStatus {
  if (job.type === 'system') return 'system'
  return job.status as JobStatus
}

/** Format a USD amount as a compact chip label ($0.42, $1.20, $12.50). */
function formatCost(usd: number | null | undefined): string | null {
  if (usd == null || !Number.isFinite(usd) || usd <= 0) return null
  return `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(usd < 100 ? 1 : 0)}`
}

export function JobBlock({ job, style, className, onClick, compact = false }: JobBlockProps): JSX.Element {
  const isDesktop = useIsDesktop()
  const qc = useQueryClient()
  const fill = getStatusFill(visibleStatus(job))
  const [progress, setProgress] = useState(0)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)

  // Progress bar for running jobs — derived from elapsed vs estimated duration.
  // Updated every 30s (no need for per-second tick; bar is coarse).
  useEffect(() => {
    if (job.status !== 'running' || !job.last_run_at) return
    const calc = (): void => {
      const elapsed = (Date.now() - new Date(job.last_run_at!).getTime()) / 60_000
      setProgress(Math.min((elapsed / (job.estimated_duration_min || 30)) * 100, 100))
    }
    calc()
    const iv = setInterval(calc, 30_000)
    return () => clearInterval(iv)
  }, [job.status, job.last_run_at, job.estimated_duration_min])

  const invalidate = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['work-queue-running'] })
    qc.invalidateQueries({ queryKey: ['work-queue-upcoming'] })
    qc.invalidateQueries({ queryKey: ['work-queue-jobs'] })
  }, [qc])

  const runNowMut = useMutation({ mutationFn: () => runJobNow(job.id), onSuccess: invalidate })
  const pauseMut = useMutation({ mutationFn: () => pauseJob(job.id), onSuccess: invalidate })
  const resumeMut = useMutation({ mutationFn: () => resumeJob(job.id), onSuccess: invalidate })
  const stopMut = useMutation({ mutationFn: () => stopJob(job.id), onSuccess: invalidate })
  const cancelMut = useMutation({ mutationFn: () => deleteJob(job.id), onSuccess: invalidate })

  const isOvertime = job.status === 'running' && progress >= 100

  // Mobile long-press for context menu
  const handleContextMenu = (e: React.MouseEvent | React.TouchEvent): void => {
    if (isDesktop) return
    e.preventDefault()
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
    setContextMenu({ x: clientX, y: clientY })
  }

  // Real jobs get full action set per status. Virtual recurring occurrences
  // get a single Run-Now (kicks off the parent job for that occurrence) so the
  // calendar still gives you a way to manually fire them.
  const realJobIdForRun = job._parent_job_id ?? job.id
  const virtualRunNow = useMutation({ mutationFn: () => runJobNow(realJobIdForRun), onSuccess: invalidate })
  const actions = job._virtual
    ? [{ label: 'Run Now', icon: Play, fn: () => virtualRunNow.mutate() }]
    : getActions(job.status)
  const modelShort = getModelShort(job.model_override)

  // Elapsed: live tick when running, frozen "ran Xm" when completed.
  const runningElapsed = useElapsedTime(job.last_run_at, job.status === 'running')
  const completedElapsed = job.status === 'completed'
    ? formatDuration(elapsedSeconds(job.last_run_at, job.completed_at ? new Date(job.completed_at).getTime() : Date.now()) ?? 0)
    : null
  const elapsedLabel = runningElapsed ?? (completedElapsed ? `ran ${completedElapsed}` : null)

  // Cost chip: actual when completed, budget cap as estimate when running, else nothing.
  const costLabel = job.status === 'completed'
    ? formatCost(job.actual_cost_usd)
    : job.status === 'running'
      ? formatCost(job.budget_cap_usd) ? `~${formatCost(job.budget_cap_usd)}` : null
      : null

  // Phase A: agent_key not yet on the job payload — falls back to generic icon.
  // Phase B will populate from audit_log.actor or work_queue.scheduled_by.
  const agentKey: AgentKey | null = null

  // Block-height-aware density: caller passes height in style, we adapt content
  // so 15-min blocks (~15-20px tall) don't render a squashed mess. Thresholds are
  // approximate; they read off the inline style.height so they update with hourHeight.
  const blockHeight = typeof style?.height === 'number'
    ? style.height
    : typeof style?.height === 'string' && style.height.endsWith('px')
      ? parseInt(style.height, 10)
      : null
  const showMeta = !compact && (blockHeight == null || blockHeight >= 36)
  const showProgress = job.status === 'running' && (blockHeight == null || blockHeight >= 28)

  return (
    <>
      {/* Outer wrapper carries the absolute positioning + size from the parent. */}
      <div className={cn('relative group', className)} style={style}>
        <div
          className={cn(
            // Notion-style: minimal rounding (rounded-sm), strong left bar (4px solid),
            // hairline border on other edges so blocks read as clean strips not pills.
            'relative h-full rounded-sm border-l-4 cursor-pointer transition-all duration-100 overflow-hidden',
            fill.fill,
            fill.border,
            'border-y border-r border-y-border-subtle border-r-border-subtle',
            fill.glow,
            // Hover state — slight brightness boost + ring so the cursor target is obvious
            'hover:brightness-110 hover:ring-1 hover:ring-text-primary/20',
            job._virtual && 'opacity-60',
            job.status === 'completed' && 'opacity-75',
            isOvertime && 'border-l-accent-red'
          )}
          onClick={onClick}
          onContextMenu={handleContextMenu}
        >
          {/* Tighter padding (py-0.5 = 2px each side) so titles vertically center
              in short blocks. justify-center collapses to centring the title row
              when meta + progress aren't shown (block too short). */}
          <div className={cn('relative px-2 py-0.5 flex flex-col h-full', !showMeta && !showProgress && 'justify-center')}>
            {/* Title row: agent icon, title, cost chip — single line, truncates */}
            <div className="flex items-center gap-1.5 min-w-0">
              <AgentIcon agent={agentKey} size={11} className="shrink-0" />
              <div className={cn('flex-1 min-w-0 text-[12px] font-semibold leading-tight truncate', fill.text)} title={job.title}>
                {job.title}
              </div>
              {costLabel && (
                <span className="shrink-0 text-[9px] font-mono tabular-nums text-text-tertiary" title={job.status === 'running' ? 'Estimated cost cap' : 'Actual cost'}>
                  {costLabel}
                </span>
              )}
            </div>

            {/* Meta row: only if block has room (≥36px) */}
            {showMeta && (
              <div className="flex items-center gap-1.5 mt-0.5 min-w-0 text-[9px] text-text-tertiary">
                <ProjectPill projectId={job.project_id} variant="dot" />
                {modelShort && <span className="font-medium truncate">{modelShort}</span>}
                {job.schedule_type === 'recurring' && <RefreshCw size={8} className="shrink-0 opacity-70" />}
                {elapsedLabel && (
                  <span className="font-mono tabular-nums ml-auto shrink-0">{elapsedLabel}</span>
                )}
              </div>
            )}

            {/* Progress bar at bottom — running only, only if room (≥28px) */}
            {showProgress && (
              <div className="mt-auto pt-1">
                <div className="h-[2px] bg-bg-tertiary/60 rounded-full overflow-hidden">
                  <div
                    className={cn('h-full rounded-full transition-all duration-300', isOvertime ? 'bg-accent-red' : 'bg-accent-amber')}
                    style={{ width: `${Math.min(progress, 100)}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Action row — floats ABOVE the block on hover via negative top offset.
            Shadow + solid bg so it reads as a tooltip. Day-column has no overflow
            constraint so this extends into the previous time-slot row's space.
            For blocks at the very top of the visible scroll area the row is
            clipped — acceptable trade-off vs. always covering the title. */}
        {isDesktop && actions.length > 0 && (
          <div className="pointer-events-none absolute -top-7 right-0 flex items-center gap-0.5 px-1 py-0.5 bg-bg-secondary border border-border-subtle rounded-md shadow-lg opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30">
            {actions.map((action) => (
              <button
                key={action.label}
                type="button"
                title={action.label}
                aria-label={action.label}
                className="pointer-events-auto w-6 h-6 flex items-center justify-center rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                onClick={(e) => { e.stopPropagation(); action.fn() }}
              >
                <action.icon size={11} />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mobile context menu */}
      {contextMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setContextMenu(null)} />
          <div
            className="fixed z-50 bg-bg-secondary border border-border rounded-lg shadow-xl py-1 min-w-[140px]"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            {actions.map((action) => (
              <button
                key={action.label}
                className="flex items-center gap-2 w-full px-3 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-bg-hover"
                onClick={() => { action.fn(); setContextMenu(null) }}
              >
                <action.icon size={12} />
                {action.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )

  function getActions(status: string): { label: string; icon: typeof Play; fn: () => void }[] {
    const items: { label: string; icon: typeof Play; fn: () => void }[] = []
    switch (status) {
      case 'scheduled':
      case 'queued':
        items.push({ label: 'Run Now', icon: Play, fn: () => runNowMut.mutate() })
        items.push({ label: 'Pause', icon: Pause, fn: () => pauseMut.mutate() })
        items.push({ label: 'Cancel', icon: X, fn: () => cancelMut.mutate() })
        break
      case 'running':
        items.push({ label: 'Stop', icon: Square, fn: () => stopMut.mutate() })
        break
      case 'paused':
        items.push({ label: 'Resume', icon: Play, fn: () => resumeMut.mutate() })
        items.push({ label: 'Cancel', icon: X, fn: () => cancelMut.mutate() })
        break
      case 'failed':
        items.push({ label: 'Retry', icon: RotateCcw, fn: () => runNowMut.mutate() })
        items.push({ label: 'Cancel', icon: X, fn: () => cancelMut.mutate() })
        break
      case 'completed':
        items.push({ label: 'Re-run', icon: RotateCcw, fn: () => runNowMut.mutate() })
        break
    }
    return items
  }
}
