import { useState, useEffect, useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Play, Pause, Square, X, RotateCcw, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { useElapsedTime } from '@/hooks/useElapsedTime'
import { elapsedSeconds, formatDuration } from '@/utils/duration'
import { type WorkQueueJob, runJobNow, pauseJob, resumeJob, stopJob, deleteJob } from '@/services/WorkQueueService'
import { getJobColour, getModelShort } from './calendarUtils'

interface JobBlockProps {
  job: WorkQueueJob
  style?: React.CSSProperties
  className?: string
  onClick?: () => void
  compact?: boolean
}

export function JobBlock({ job, style, className, onClick, compact = false }: JobBlockProps) {
  const isDesktop = useIsDesktop()
  const qc = useQueryClient()
  const colour = getJobColour(job)
  const [progress, setProgress] = useState(0)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)

  // Progress for running jobs
  useEffect(() => {
    if (job.status !== 'running' || !job.last_run_at) return
    const calc = () => {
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

  // Mobile long-press
  const handleContextMenu = (e: React.MouseEvent | React.TouchEvent) => {
    if (isDesktop) return
    e.preventDefault()
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY
    setContextMenu({ x: clientX, y: clientY })
  }

  const actions = job._virtual ? [] : getActions(job.status)
  const modelShort = getModelShort(job.model_override)

  // Elapsed time display. Running: live tick from last_run_at. Completed: frozen duration.
  const runningElapsed = useElapsedTime(job.last_run_at, job.status === 'running')
  const completedElapsed = job.status === 'completed'
    ? formatDuration(elapsedSeconds(job.last_run_at, job.completed_at ? new Date(job.completed_at).getTime() : Date.now()) ?? 0)
    : null
  const elapsedLabel = runningElapsed ?? (completedElapsed ? `ran ${completedElapsed}` : null)

  return (
    <>
      <div
        className={cn(
          'relative rounded-lg border border-border-subtle cursor-pointer transition-transform duration-100 overflow-hidden group',
          colour.bg,
          `border-l-[3px] ${colour.border}`,
          job._virtual && 'border-dashed opacity-60',
          job.status === 'running' && 'animate-pulse',
          job.status === 'completed' && 'opacity-50',
          job.status === 'failed' && 'opacity-75',
          isOvertime && 'border-accent-red/60',
          className
        )}
        style={style}
        onClick={onClick}
        onContextMenu={handleContextMenu}
      >
        {/* Progress fill for running */}
        {job.status === 'running' && (
          <div
            className="absolute left-0 top-0 bottom-0 bg-accent-amber/10 pointer-events-none rounded-l-lg"
            style={{ width: `${progress}%` }}
          />
        )}

        <div className="relative px-2 py-1">
          <div className={cn('text-[11px] font-semibold leading-tight truncate', colour.text)}>
            {job.status === 'completed' && '✓ '}
            {job.status === 'failed' && '✗ '}
            {job.title}
          </div>
          {!compact && (
            <div className="flex items-center gap-1 mt-0.5">
              {modelShort && (
                <span className={cn('text-[9px] font-semibold px-1.5 py-px rounded-full', `bg-${colour.badge === 'default' ? 'bg-tertiary' : `accent-${colour.badge}/12`}`, colour.text)}>
                  {modelShort}
                </span>
              )}
              {job.schedule_type === 'recurring' && (
                <RefreshCw size={9} className="text-text-tertiary" />
              )}
              {elapsedLabel && (
                <span className="text-[9px] text-text-tertiary font-mono tabular-nums ml-auto">
                  {elapsedLabel}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Desktop hover actions */}
        {isDesktop && actions.length > 0 && (
          <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {actions.map((action) => (
              <button
                key={action.label}
                title={action.label}
                className="w-[18px] h-[18px] flex items-center justify-center rounded bg-black/40 text-text-secondary hover:bg-black/60 hover:text-text-primary"
                onClick={(e) => { e.stopPropagation(); action.fn() }}
              >
                <action.icon size={10} />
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

  function getActions(status: string) {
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
    }
    return items
  }
}
