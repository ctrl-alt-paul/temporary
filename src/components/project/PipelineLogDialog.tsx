/**
 * PipelineLogDialog — persistent pipeline run log viewer.
 * CEO-grade polish: dark glass panels, neon accents, monospace log.
 * Shows all pipeline runs for a project, log entries per run.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { Modal } from '@/components/ui'
import { Loader2, ChevronDown, ChevronRight, CheckCircle2, AlertCircle, Clock, Pause } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Types ───────────────────────────────────────────────────────────────────

interface LogEntry {
  time: string
  event: string
  message?: string
  taskId?: string
  title?: string
  stage?: string
  attempt?: number
  maxAttempts?: number
  feedback?: string
  commitHash?: string
  costUsd?: number
  tokensInput?: number
  tokensOutput?: number
  error?: string
  reason?: string
  from?: string
  to?: string
  fromStage?: string
  tasksCompleted?: number
  totalCost?: number
  elapsed?: number
  recommendation?: string
  bugCount?: number
  round?: number
  autoResume?: boolean
  resumeFromStage?: string
  fixTaskIds?: string[]
  qaTaskId?: string
}

interface PipelineRun {
  id: string
  project_id: string
  status: 'running' | 'paused' | 'complete' | 'error' | 'cancelled'
  current_stage: string
  from_stage: string
  tasks_completed: number
  stages_completed: number
  total_cost_usd: number
  error: string | null
  log: LogEntry[]
  started_at: string
  updated_at: string
  completed_at: string | null
}

interface PipelineLogDialogProps {
  open: boolean
  onClose: () => void
  projectId: string
  projectName: string
}

// ─── Event formatting ────────────────────────────────────────────────────────

function formatLogEntry(entry: LogEntry): { icon: string; text: string; color: string } {
  switch (entry.event) {
    case 'pipeline_started':
      return { icon: '🚀', text: `Pipeline started from ${entry.fromStage ?? '?'} stage`, color: 'text-accent-cyan' }
    case 'task_started':
      return { icon: '▶', text: `Running: ${entry.title ?? 'task'} (${entry.stage ?? '?'})`, color: 'text-text-primary' }
    case 'task_progress':
      return { icon: '📋', text: entry.message ?? '', color: 'text-text-secondary' }
    case 'task_stall_nudge':
      return { icon: '⚠️', text: `Task stalled — nudging`, color: 'text-accent-amber' }
    case 'task_validating':
      return { icon: '🔍', text: `Validating (attempt ${entry.attempt ?? '?'})…`, color: 'text-accent-purple' }
    case 'task_validated':
      return {
        icon: '✅',
        text: `Validation passed${entry.commitHash ? ` (${entry.commitHash.slice(0, 7)})` : ''} — attempt ${entry.attempt ?? '?'}`,
        color: 'text-accent-green',
      }
    case 'task_validation_failed':
      return {
        icon: '⚠️',
        text: `Validation failed (${entry.attempt ?? '?'}/${entry.maxAttempts ?? '?'})${entry.feedback ? ': ' + entry.feedback.slice(0, 120) : ''}`,
        color: 'text-accent-amber',
      }
    case 'task_complete': {
      const cost = entry.costUsd ? ` ($${entry.costUsd.toFixed(4)})` : ''
      const attempts = entry.attempt && entry.attempt > 1 ? ` · ${entry.attempt} attempts` : ''
      return { icon: '✅', text: `Task complete${cost}${attempts}`, color: 'text-accent-green' }
    }
    case 'task_failed':
      return { icon: '❌', text: `Task failed: ${entry.error ?? 'unknown error'}`, color: 'text-accent-red' }
    case 'task_blocked':
      return { icon: '🚫', text: `Task blocked: ${entry.reason ?? ''}`, color: 'text-accent-red' }
    case 'task_cancelled':
      return { icon: '⏹', text: 'Task cancelled', color: 'text-text-tertiary' }
    case 'task_skipped':
      return { icon: '⏭', text: `Skipped: ${entry.title ?? 'task'} — ${entry.reason ?? ''}`, color: 'text-text-tertiary' }
    case 'stage_skipped':
      return { icon: '⏭', text: `${entry.stage ?? ''} — ${entry.reason ?? 'skipped'}`, color: 'text-text-tertiary' }
    case 'stage_advanced':
      return { icon: '➡️', text: `Advanced: ${entry.from ?? '?'} → ${entry.to ?? '?'}`, color: 'text-accent-cyan' }
    case 'pipeline_paused':
      return { icon: '⏸', text: `Pipeline paused at ${entry.stage ?? '?'} — ${entry.reason ?? ''}`, color: 'text-accent-amber' }
    case 'pipeline_complete': {
      const cost = entry.totalCost ? ` · $${Number(entry.totalCost).toFixed(4)}` : ''
      return {
        icon: '🏁',
        text: `Pipeline complete — ${entry.tasksCompleted ?? '?'} tasks${entry.elapsed ? ` · ${entry.elapsed}s` : ''}${cost}`,
        color: 'text-accent-green',
      }
    }
    case 'pipeline_error':
      return { icon: '❌', text: `Pipeline error: ${entry.error ?? ''}`, color: 'text-accent-red' }
    case 'pipeline_cancelled':
      return { icon: '⏹', text: 'Pipeline cancelled', color: 'text-text-tertiary' }
    case 'qa_bugs_found': {
      const rec = entry.recommendation === 'block' ? '🔴 Block' : '🟡 Fix Required'
      const autoMsg = entry.autoResume ? ' — auto-resuming build' : ' — paused, resume from build'
      return {
        icon: '🐛',
        text: `QA ${rec}: ${entry.bugCount ?? 0} bug(s) found (round ${entry.round ?? '?'})${autoMsg}`,
        color: 'text-accent-amber',
      }
    }
    default:
      return { icon: '·', text: entry.message ?? entry.event, color: 'text-text-tertiary' }
  }
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch {
    return iso
  }
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-AU', {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function formatElapsed(startedAt: string, completedAt: string | null): string {
  try {
    const start = new Date(startedAt).getTime()
    const end = completedAt ? new Date(completedAt).getTime() : Date.now()
    const secs = Math.round((end - start) / 1000)
    if (secs < 60) return `${secs}s`
    const mins = Math.floor(secs / 60)
    return `${mins}m ${secs % 60}s`
  } catch {
    return '—'
  }
}

// ─── Status badge ─────────────────────────────────────────────────────────────

function RunStatusBadge({ status }: { status: string }) {
  const cfg: Record<string, { icon: React.ReactNode; label: string; cls: string }> = {
    running:   { icon: <Loader2 className="w-3 h-3 animate-spin" />, label: 'Running', cls: 'text-accent-cyan border-accent-cyan/30 bg-accent-cyan/10' },
    paused:    { icon: <Pause className="w-3 h-3" />, label: 'Paused', cls: 'text-accent-amber border-accent-amber/30 bg-accent-amber/10' },
    complete:  { icon: <CheckCircle2 className="w-3 h-3" />, label: 'Complete', cls: 'text-accent-green border-accent-green/30 bg-accent-green/10' },
    error:     { icon: <AlertCircle className="w-3 h-3" />, label: 'Error', cls: 'text-accent-red border-accent-red/30 bg-accent-red/10' },
    cancelled: { icon: <Clock className="w-3 h-3" />, label: 'Cancelled', cls: 'text-text-tertiary border-border bg-bg-tertiary' },
  }
  const c = cfg[status] ?? cfg.cancelled
  return (
    <span className={cn('inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border', c.cls)}>
      {c.icon}{c.label}
    </span>
  )
}

// ─── Single run row ───────────────────────────────────────────────────────────

function RunRow({ run, defaultOpen }: { run: PipelineRun; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)

  const totalCost = run.total_cost_usd
    || run.log.filter(e => e.event === 'task_complete').reduce((s, e) => s + (e.costUsd ?? 0), 0)

  return (
    <div className="rounded-xl border border-border bg-bg-tertiary/30 overflow-hidden">
      {/* Run header */}
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-bg-hover/40 transition-colors text-left"
      >
        <div className="shrink-0">
          {open
            ? <ChevronDown className="w-3.5 h-3.5 text-text-tertiary" />
            : <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
          }
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <RunStatusBadge status={run.status} />
            <span className="text-xs text-text-secondary font-mono">
              {formatDate(run.started_at)}
            </span>
            <span className="text-text-quaternary text-[10px]">·</span>
            <span className="text-[10px] text-text-tertiary">
              {formatElapsed(run.started_at, run.completed_at)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 text-[10px] text-text-tertiary">
          <span>
            <span className="text-text-secondary font-medium">{run.tasks_completed}</span> tasks
          </span>
          {totalCost > 0 && (
            <span className="text-accent-purple font-medium font-mono">
              ${totalCost.toFixed(4)}
            </span>
          )}
          {run.error && (
            <span className="text-accent-red truncate max-w-[120px]" title={run.error}>
              {run.error.slice(0, 40)}
            </span>
          )}
        </div>
      </button>

      {/* Log entries */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="border-t border-border/50 px-4 py-3 max-h-80 overflow-y-auto space-y-0.5">
              {run.log.length === 0 ? (
                <p className="text-xs text-text-tertiary italic">No log entries</p>
              ) : (
                run.log.map((entry, i) => {
                  const { icon, text, color } = formatLogEntry(entry)
                  if (!text) return null
                  return (
                    <div key={i} className="flex gap-2.5 py-0.5 items-baseline">
                      <span className="text-[10px] text-text-quaternary font-mono shrink-0 w-[68px]">
                        {formatTime(entry.time)}
                      </span>
                      <span className="text-[10px] shrink-0 leading-4">{icon}</span>
                      <span className={cn('text-xs leading-4 break-words min-w-0', color)}>{text}</span>
                    </div>
                  )
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ─── Main dialog ──────────────────────────────────────────────────────────────

export function PipelineLogDialog({ open, onClose, projectId, projectName }: PipelineLogDialogProps) {
  const runsQuery = useQuery({
    queryKey: ['pipeline-runs', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/projects/${projectId}/pipeline/runs`)
      if (!res.ok) throw new Error('Failed to load pipeline runs')
      return res.json() as Promise<{ runs: PipelineRun[] }>
    },
    enabled: open && !!projectId,
    staleTime: 10_000,
    refetchInterval: open ? 10_000 : false,
  })

  const runs = runsQuery.data?.runs ?? []

  return (
    <Modal open={open} onClose={onClose} title="Pipeline Log" className="max-w-3xl">
      <div className="space-y-md">

        {/* Summary bar */}
        {runs.length > 0 && (
          <div className="flex items-center gap-md px-md py-sm rounded-lg bg-bg-primary/50 border border-border-subtle text-xs text-text-tertiary">
            <span>
              <span className="text-text-secondary font-medium">{projectName}</span>
            </span>
            <span className="text-border">·</span>
            <span>
              <span className="text-text-secondary font-medium">{runs.length}</span> pipeline run{runs.length !== 1 ? 's' : ''}
            </span>
            <span className="text-border">·</span>
            <span>
              <span className="text-accent-purple font-medium font-mono">
                ${runs.reduce((s, r) => s + (r.total_cost_usd ?? 0), 0).toFixed(4)}
              </span> total cost
            </span>
          </div>
        )}

        {/* Content */}
        {runsQuery.isLoading ? (
          <div className="flex items-center justify-center py-xl">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        ) : runsQuery.isError ? (
          <div className="flex items-center justify-center py-xl text-accent-red text-sm">
            <AlertCircle className="w-4 h-4 mr-2" />
            Failed to load pipeline runs
          </div>
        ) : runs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-xl gap-2 text-text-tertiary">
            <Clock className="w-8 h-8 opacity-30" />
            <p className="text-sm">No pipeline runs yet</p>
          </div>
        ) : (
          <div className="space-y-sm max-h-[60vh] overflow-y-auto pr-1">
            {runs.map((run, i) => (
              <RunRow key={run.id} run={run} defaultOpen={i === 0} />
            ))}
          </div>
        )}

      </div>
    </Modal>
  )
}
