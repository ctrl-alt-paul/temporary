import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Play, Pause, Square, RotateCcw, Pencil, Trash2, Brain, ChevronDown } from 'lucide-react'
import { Badge, Modal } from '@/components/ui'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { useElapsedTime } from '@/hooks/useElapsedTime'
import { elapsedSeconds, formatDuration, durationDeltaMinutes } from '@/utils/duration'
import {
  type WorkQueueJob, type JobRunLog,
  getJobLogs, getJobMemory, runJobNow, pauseJob, resumeJob, stopJob, deleteJob,
} from '@/services/WorkQueueService'
import { cronToHuman, getModelShort } from './calendarUtils'
import { getStatusFill } from '@/components/ui/StatusFill'
import { ProjectPill } from '@/components/ui/ProjectPill'

interface JobDetailPanelProps {
  job: WorkQueueJob | null
  onClose: () => void
  onEditSchedule?: (job: WorkQueueJob) => void
  inline?: boolean
}

export function JobDetailPanel({ job, onClose, onEditSchedule, inline = false }: JobDetailPanelProps) {
  const isDesktop = useIsDesktop()
  const qc = useQueryClient()

  // For virtual occurrences, use the parent job id for API calls
  const realJobId = job?._parent_job_id || job?.id || null

  const logsQ = useQuery({
    queryKey: ['work-queue-logs', realJobId],
    queryFn: () => getJobLogs(realJobId!),
    enabled: !!realJobId,
  })

  // Escape to close
  useEffect(() => {
    if (!job || inline) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [job, onClose, inline])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['work-queue-running'] })
    qc.invalidateQueries({ queryKey: ['work-queue-upcoming'] })
    qc.invalidateQueries({ queryKey: ['work-queue-jobs'] })
  }

  const runNowMut = useMutation({ mutationFn: () => runJobNow(realJobId!), onSuccess: invalidate })
  const pauseMut = useMutation({ mutationFn: () => pauseJob(realJobId!), onSuccess: invalidate })
  const resumeMut = useMutation({ mutationFn: () => resumeJob(realJobId!), onSuccess: invalidate })
  const stopMut = useMutation({ mutationFn: () => stopJob(realJobId!), onSuccess: invalidate })
  const cancelMut = useMutation({ mutationFn: () => deleteJob(realJobId!), onSuccess: invalidate })
  const deleteMut = useMutation({
    mutationFn: () => deleteJob(realJobId!),
    onSuccess: () => { invalidate(); onClose() },
  })

  const [memoryOpen, setMemoryOpen] = useState(false)

  const handleDelete = () => {
    if (window.confirm(`Delete job "${job?.title}"? This cannot be undone.`)) {
      deleteMut.mutate()
    }
  }

  const handleEditSchedule = () => {
    if (job && onEditSchedule) {
      onEditSchedule(job)
      onClose()
    }
  }

  if (inline && job) return <InlineContent job={job} logs={logsQ.data?.logs ?? []} />

  // Spec 03 §3.4: desktop = slide-in overlay on right (grid stays visible underneath, no opaque backdrop).
  // Mobile = bottom sheet.
  return (
    <AnimatePresence>
      {job && (
        <>
          {/* Transparent click-catch — closes panel when grid is clicked. No opaque tint. */}
          <div
            className="fixed inset-0 z-40"
            onClick={onClose}
            aria-hidden
          />
          {isDesktop ? (
            /* Desktop: right-anchored slide-in. 40vw with sensible min/max so it scales. */
            <motion.div
              className="fixed top-0 right-0 h-full bg-bg-secondary border-l border-border z-50 flex flex-col overflow-y-auto shadow-[0_0_40px_rgba(0,0,0,0.4)]"
              style={{ width: 'min(640px, max(360px, 40vw))' }}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            >
              {renderPanelBody(job)}
            </motion.div>
          ) : (
            /* Mobile: bottom sheet. */
            <motion.div
              className="fixed bottom-0 left-0 right-0 max-h-[85vh] bg-bg-secondary border-t border-border rounded-t-2xl z-50 flex flex-col overflow-y-auto shadow-[0_-8px_32px_rgba(0,0,0,0.4)]"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            >
              <div className="w-10 h-1 rounded-full bg-border mx-auto my-3" />
              {renderPanelBody(job)}
            </motion.div>
          )}

          {job.type === 'general' && realJobId && (
            <JobMemoryDialog jobId={realJobId} open={memoryOpen} onClose={() => setMemoryOpen(false)} />
          )}
        </>
      )}
    </AnimatePresence>
  )

  function renderPanelBody(job: WorkQueueJob): JSX.Element {
    const fill = getStatusFill(job.type === 'system' ? 'system' : job.status)
    const modelShort = getModelShort(job.model_override)
    const modelUsed = logsQ.data?.logs?.[0]?.model_used ?? modelShort
    return (
      <>
            {/* Status-tinted top stripe — picks up the same accent as the calendar block */}
            <div className={cn('h-1', fill.fill)} />

            {/* Header — title prominent, supporting badges row below */}
            <div className="flex items-start justify-between gap-3 p-5 border-b border-border-subtle">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-text-primary leading-snug" title={job.title}>{job.title}</h2>
                <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                  {/* Status badge */}
                  <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border', fill.fill, fill.border)}>
                    <span className={cn('w-1.5 h-1.5 rounded-full', fill.dot)} aria-hidden />
                    <span className="capitalize text-text-primary">{job.status}</span>
                  </span>
                  {/* Type badge */}
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-bg-tertiary border border-border-subtle text-text-secondary capitalize">
                    {job.type}
                  </span>
                  {/* Model badge — used when known, override otherwise */}
                  {modelUsed && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-bg-tertiary border border-border-subtle text-text-secondary font-mono text-[11px]" title={`Model: ${modelUsed}`}>
                      {modelUsed}
                    </span>
                  )}
                  {/* Recurring badge */}
                  {job.schedule_type === 'recurring' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-purple/15 border border-accent-purple/40 text-accent-purple">
                      ↻ Recurring
                    </span>
                  )}
                  {/* Project pill */}
                  {job.project_id && <ProjectPill projectId={job.project_id} variant="pill" />}
                </div>
              </div>
              <button onClick={onClose} aria-label="Close" className="shrink-0 text-text-tertiary hover:text-text-primary min-h-[44px] min-w-[44px] -mr-2 -mt-2 p-1 flex items-center justify-center">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-5 flex-1">
              <DetailContent job={job} logs={logsQ.data?.logs ?? []} />

              {/* Actions */}
              <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 pt-2 border-t border-border">
                {(job.status === 'scheduled' || job.status === 'queued') && (
                  <>
                    <ActionBtn label="Run Now" icon={Play} onClick={() => runNowMut.mutate()} loading={runNowMut.isPending} />
                    <ActionBtn label="Pause" icon={Pause} onClick={() => pauseMut.mutate()} loading={pauseMut.isPending} />
                    <ActionBtn label="Cancel" icon={X} onClick={() => cancelMut.mutate()} loading={cancelMut.isPending} variant="danger" />
                  </>
                )}
                {job.status === 'running' && (
                  <ActionBtn label="Stop" icon={Square} onClick={() => stopMut.mutate()} loading={stopMut.isPending} variant="danger" />
                )}
                {job.status === 'paused' && (
                  <>
                    <ActionBtn label="Resume" icon={Play} onClick={() => resumeMut.mutate()} loading={resumeMut.isPending} />
                    <ActionBtn label="Cancel" icon={X} onClick={() => cancelMut.mutate()} loading={cancelMut.isPending} variant="danger" />
                  </>
                )}
                {job.status === 'failed' && (
                  <>
                    <ActionBtn label="Retry" icon={RotateCcw} onClick={() => runNowMut.mutate()} loading={runNowMut.isPending} />
                    <ActionBtn label="Cancel" icon={X} onClick={() => cancelMut.mutate()} loading={cancelMut.isPending} variant="danger" />
                  </>
                )}
                <ActionBtn label="Edit Schedule" icon={Pencil} onClick={handleEditSchedule} loading={false} />
                {job.type === 'general' && (
                  <ActionBtn label="View Memory" icon={Brain} onClick={() => setMemoryOpen(true)} loading={false} />
                )}
                <ActionBtn label="Delete" icon={Trash2} onClick={handleDelete} loading={deleteMut.isPending} variant="danger" />
              </div>
            </div>
      </>
    )
  }
}

function DetailContent({ job, logs }: { job: WorkQueueJob; logs: JobRunLog[] }) {
  // Last run time — used for the third stat tile when present (helpful context
  // for completed/failed jobs); falls back to '—' for never-run.
  const lastRunLabel = job.last_run_at
    ? new Date(job.last_run_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : job.completed_at
      ? new Date(job.completed_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
      : '—'
  const lastRunHint = logs[0]?.status ? `last status: ${logs[0].status}` : undefined

  return (
    <>
      {/* Elapsed-time readout (live for running, frozen for completed) */}
      <ElapsedSection job={job} />

      {/* Stat tiles — three across, all numeric / time data. Model moved to a
          badge in the panel header (more compact + matches calendar block style). */}
      <div className="grid grid-cols-3 gap-2">
        <StatTile label="Duration" value={`~${job.estimated_duration_min}m`} hint={job.estimated_duration_min ? 'estimate' : undefined} />
        <StatTile
          label="Cost"
          value={job.actual_cost_usd > 0 ? `$${job.actual_cost_usd.toFixed(2)}` : '—'}
          hint={job.budget_cap_usd ? `cap $${job.budget_cap_usd.toFixed(2)}` : undefined}
          tone={job.budget_cap_usd && job.actual_cost_usd >= job.budget_cap_usd ? 'danger' : undefined}
        />
        <StatTile label="Last run" value={lastRunLabel} hint={lastRunHint} />
      </div>

      {/* Schedule card — date/time + cron summary if recurring */}
      {(job.scheduled_at || job.cron_expression) && (
        <Section title="Schedule">
          {job.scheduled_at && (
            <Row label="Next" value={new Date(job.scheduled_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} />
          )}
          {job.cron_expression && (
            <RecurringInfo cronExpression={job.cron_expression} nextRunAt={job.next_run_at} />
          )}
        </Section>
      )}

      {/* Budget bar — kept as a visual element since it's a progress indicator */}
      {job.budget_cap_usd != null && job.budget_cap_usd > 0 && (
        <Section title="Budget">
          <div className="flex justify-between text-[11px] text-text-secondary mb-1.5">
            <span className="font-mono tabular-nums">${job.actual_cost_usd.toFixed(2)}</span>
            <span className="text-text-tertiary font-mono tabular-nums">${job.budget_cap_usd.toFixed(2)}</span>
          </div>
          <div className="h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
            <div
              className={cn('h-full rounded-full transition-all', job.actual_cost_usd >= job.budget_cap_usd ? 'bg-accent-red' : 'bg-accent-cyan')}
              style={{ width: `${Math.min((job.actual_cost_usd / job.budget_cap_usd) * 100, 100)}%` }}
            />
          </div>
        </Section>
      )}

      {/* Description / prompt */}
      {job.description && (
        <Section title={job.type === 'general' ? 'Prompt' : 'Description'}>
          <p className="text-xs text-text-secondary whitespace-pre-wrap leading-relaxed">{job.description}</p>
        </Section>
      )}

      {/* Notification indicator */}
      {job.notify_on_complete && (
        <NotifyBadge value={job.notify_on_complete} />
      )}

      {/* Result / Output */}
      {job.status === 'completed' && (job.notify_summary || job.result_json) && (
        <div>
          <h4 className="text-xs font-medium text-text-tertiary mb-2">Result</h4>
          <div className="p-3 rounded-lg bg-bg-tertiary border border-border-subtle text-xs text-text-secondary whitespace-pre-wrap max-h-[200px] overflow-y-auto">
            {job.notify_summary || (() => {
              try { return JSON.parse(job.result_json!).summary || job.result_json } catch { return job.result_json }
            })()}
          </div>
          {(() => {
            try {
              const parsed = JSON.parse(job.result_json || '{}')
              if (parsed.sessionKey) {
                return (
                  <Link to={`/chat?session=${encodeURIComponent(parsed.sessionKey)}`}
                    className="inline-flex items-center gap-1 mt-2 text-[11px] text-accent-cyan hover:underline">
                    View full session →
                  </Link>
                )
              }
            } catch {}
            return null
          })()}
        </div>
      )}

      {/* Run log table */}
      {logs.length > 0 && (
        <div>
          <h4 className="text-xs font-medium text-text-tertiary mb-2">Run History</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-text-tertiary border-b border-border-subtle">
                  <th className="text-left py-1 pr-2 font-medium">Date</th>
                  <th className="text-left py-1 pr-2 font-medium">Duration</th>
                  <th className="text-left py-1 pr-2 font-medium">Cost</th>
                  <th className="text-left py-1 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.slice(0, 10).map((log) => (
                  <tr key={log.id} className="border-b border-border-subtle/50 text-text-secondary">
                    <td className="py-1 pr-2">{new Date(log.started_at).toLocaleDateString()}</td>
                    <td className="py-1 pr-2">{log.duration_sec != null ? `${log.duration_sec}s` : '--'}</td>
                    <td className="py-1 pr-2">${log.actual_cost_usd.toFixed(3)}</td>
                    <td className="py-1">
                      <Badge variant={log.status === 'completed' ? 'green' : log.status === 'failed' ? 'red' : 'default'} className="text-[9px]">
                        {log.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* System job run output */}
      {job.type === 'system' && logs.length > 0 && (
        <SystemJobRunOutput logs={logs} />
      )}

      {/* Error */}
      {job.error && (
        <div className="p-2 rounded-lg bg-accent-red/10 border border-accent-red/20 text-[11px] text-accent-red">
          {job.error}
        </div>
      )}
    </>
  )
}

// ─── System job per-run output ─────────────────────────────────────────────

interface SystemStepOutput {
  step: number
  command: string
  args?: string[]
  stdout?: string
  stderr?: string
  exitCode: number
  durationSec?: number
}

function SystemJobRunOutput({ logs }: { logs: JobRunLog[] }) {
  const [expandedRun, setExpandedRun] = useState<string | null>(null)

  // Only show logs that have output_json
  const logsWithOutput = logs.filter((l) => l.output_json)
  if (logsWithOutput.length === 0) return null

  return (
    <div>
      <h4 className="text-xs font-medium text-text-tertiary mb-2">Run Output</h4>
      <div className="space-y-2">
        {logsWithOutput.slice(0, 5).map((log) => {
          const isOpen = expandedRun === log.id
          let parsed: { steps?: SystemStepOutput[] } = {}
          try { parsed = JSON.parse(log.output_json!) } catch { /* malformed */ }
          const steps = parsed.steps ?? []

          return (
            <div key={log.id} className="rounded-lg border border-border-subtle bg-bg-tertiary overflow-hidden">
              <button
                onClick={() => setExpandedRun(isOpen ? null : log.id)}
                className="w-full flex items-center justify-between px-3 py-2 text-[11px] text-text-secondary hover:bg-bg-hover transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Badge variant={log.status === 'completed' ? 'green' : 'red'} className="text-[9px]">{log.status}</Badge>
                  <span>{new Date(log.started_at).toLocaleString()}</span>
                  {log.duration_sec != null && <span className="text-text-tertiary">({log.duration_sec}s)</span>}
                </span>
                <ChevronDown size={12} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && (
                <div className="px-3 pb-3 space-y-2 border-t border-border-subtle">
                  {steps.map((s, i) => (
                    <SystemStepCard key={i} step={s} />
                  ))}
                  {steps.length === 0 && (
                    <p className="text-[10px] text-text-tertiary py-1">No step data available.</p>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SystemStepCard({ step }: { step: SystemStepOutput }) {
  const [showFull, setShowFull] = useState(false)
  const cmdLine = [step.command, ...(step.args ?? [])].join(' ')
  const hasOutput = !!(step.stdout?.trim() || step.stderr?.trim())
  const isSuccess = step.exitCode === 0

  return (
    <div className="pt-2">
      <div className="flex items-center justify-between text-[10px]">
        <code className="text-accent-cyan truncate max-w-[70%]">{cmdLine}</code>
        <span className="flex items-center gap-2 text-text-tertiary shrink-0">
          {step.durationSec != null && <span>{step.durationSec}s</span>}
          <Badge variant={isSuccess ? 'green' : 'red'} className="text-[9px]">
            exit {step.exitCode}
          </Badge>
        </span>
      </div>
      {hasOutput && (
        <>
          <pre
            className={`mt-1 text-[10px] leading-relaxed whitespace-pre-wrap break-all rounded p-2 border border-border-subtle overflow-hidden ${
              isSuccess ? 'bg-bg-primary text-text-secondary' : 'bg-accent-red/5 text-accent-red'
            } ${showFull ? 'max-h-[400px] overflow-y-auto' : 'max-h-[80px]'}`}
          >
            {step.stderr?.trim() ? step.stderr.trim() : step.stdout?.trim()}
          </pre>
          {(step.stdout?.trim() || '').length > 200 && (
            <button
              onClick={() => setShowFull(!showFull)}
              className="text-[10px] text-accent-cyan hover:underline mt-0.5"
            >
              {showFull ? 'Show less' : 'Show more'}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function InlineContent({ job, logs }: { job: WorkQueueJob; logs: JobRunLog[] }) {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="px-4 py-3 border-t border-border-subtle bg-bg-tertiary/50"
    >
      <DetailContent job={job} logs={logs} />
    </motion.div>
  )
}

/** Compact stat tile used in the detail panel header strip. */
function StatTile({ label, value, hint, tone, mono }: {
  label: string
  value: string
  hint?: string
  tone?: 'danger' | 'success'
  mono?: boolean
}): JSX.Element {
  const valueClass = tone === 'danger' ? 'text-accent-red' : tone === 'success' ? 'text-accent-green' : 'text-text-primary'
  return (
    <div className="rounded-lg bg-bg-tertiary/60 border border-border-subtle px-3 py-2.5">
      <div className="text-[10px] uppercase tracking-wider text-text-tertiary mb-0.5">{label}</div>
      <div className={cn('text-sm font-semibold leading-tight truncate', mono && 'font-mono', valueClass)} title={value}>{value}</div>
      {hint && <div className="text-[10px] text-text-tertiary mt-0.5 truncate" title={hint}>{hint}</div>}
    </div>
  )
}

/** Titled card section in the detail panel body. */
function Section({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <div className="rounded-lg bg-bg-tertiary/40 border border-border-subtle px-3 py-2.5">
      <div className="text-[10px] uppercase tracking-wider text-text-tertiary mb-1.5">{title}</div>
      {children}
    </div>
  )
}

/** Label / value row used inside Section. */
function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-text-tertiary">{label}</span>
      <span className="text-text-primary font-medium">{value}</span>
    </div>
  )
}

/**
 * Elapsed-time readout for a job: live tick while running, frozen duration on completion,
 * with signed delta vs estimate. Returns null for jobs that haven't started.
 */
function ElapsedSection({ job }: { job: WorkQueueJob }) {
  const liveElapsed = useElapsedTime(job.last_run_at, job.status === 'running')
  if (!job.last_run_at) return null

  // Completed: freeze at completed_at (fall back to now if missing, defensive).
  const completedSec = job.status === 'completed'
    ? elapsedSeconds(job.last_run_at, job.completed_at ? new Date(job.completed_at).getTime() : Date.now())
    : null
  const completedLabel = completedSec != null ? formatDuration(completedSec) : null

  const label = job.status === 'running' ? liveElapsed : completedLabel
  if (!label) return null

  // Delta chip only when we have a completed duration AND an estimate.
  const deltaMin = job.status === 'completed'
    ? durationDeltaMinutes(completedSec, job.estimated_duration_min)
    : null

  const deltaClass = deltaMin == null
    ? null
    : deltaMin > 0 ? 'bg-accent-red/15 text-accent-red' : deltaMin < 0 ? 'bg-accent-green/15 text-accent-green' : 'bg-bg-tertiary text-text-secondary'

  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="text-text-tertiary">
        {job.status === 'running' ? 'Running for' : 'Ran for'}
      </span>
      <span className="font-mono tabular-nums text-text-primary">{label}</span>
      {deltaMin != null && (
        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${deltaClass}`} title="vs estimate">
          {deltaMin > 0 ? '+' : ''}{deltaMin}m
        </span>
      )}
    </div>
  )
}

function ActionBtn({ label, icon: Icon, onClick, loading, variant = 'default' }: {
  label: string; icon: typeof Play; onClick: () => void; loading: boolean; variant?: 'default' | 'danger'
}) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className={`flex items-center gap-1.5 px-3 min-h-[44px] rounded-md text-xs font-medium transition-colors disabled:opacity-50
        ${variant === 'danger'
          ? 'bg-accent-red/10 text-accent-red hover:bg-accent-red/20'
          : 'bg-bg-tertiary text-text-secondary hover:text-text-primary hover:bg-bg-hover'
        }`}
    >
      <Icon size={12} />
      {label}
    </button>
  )
}

function NotifyBadge({ value }: { value: string }) {
  const lower = value.toLowerCase()
  let label: string
  if (lower === 'both' || (lower.includes('dashboard') && lower.includes('telegram'))) {
    label = '\u{1F514}\u{1F4F1} Both'
  } else if (lower.includes('telegram')) {
    label = '\u{1F4F1} Telegram'
  } else {
    label = '\u{1F514} Dashboard'
  }
  return (
    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/20">
      {label}
    </span>
  )
}

function JobMemoryDialog({ jobId, open, onClose }: { jobId: string; open: boolean; onClose: () => void }) {
  const memoryQ = useQuery({
    queryKey: ['job-memory', jobId],
    queryFn: () => getJobMemory(jobId),
    enabled: open,
  })

  return (
    <Modal open={open} onClose={onClose} title="Job Memory" size="md">
      {memoryQ.isLoading && (
        <p className="text-xs text-text-tertiary">Loading...</p>
      )}
      {memoryQ.isError && (
        <p className="text-xs text-accent-red">Failed to load memory file.</p>
      )}
      {memoryQ.data && !memoryQ.data.exists && (
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <Brain size={24} className="text-text-tertiary mb-2" />
          <p className="text-sm text-text-secondary">No memory file yet.</p>
          <p className="text-xs text-text-tertiary mt-1">A memory file will be created on the first run.</p>
        </div>
      )}
      {memoryQ.data?.exists && (
        <pre className="text-xs text-text-secondary whitespace-pre-wrap bg-bg-tertiary rounded-lg p-3 border border-border-subtle overflow-y-auto max-h-[60vh]">
          {memoryQ.data.content}
        </pre>
      )}
      <p className="text-[10px] text-text-tertiary mt-2 truncate">{memoryQ.data?.path}</p>
    </Modal>
  )
}

function RecurringInfo({ cronExpression, nextRunAt }: { cronExpression: string; nextRunAt: string | null }) {
  const [nextRuns, setNextRuns] = useState<Date[] | null>(null)

  useEffect(() => {
    import('cron-parser')
      .then(({ CronExpressionParser }) => {
        const interval = CronExpressionParser.parse(cronExpression, { tz: 'Australia/Brisbane' })
        setNextRuns(Array.from({ length: 3 }, () => interval.next().toDate()))
      })
      .catch(() => { /* cron-parser not available in browser bundle */ })
  }, [cronExpression])

  return (
    <>
      <div><span className="text-text-tertiary">Schedule:</span> {cronToHuman(cronExpression)}</div>
      {nextRuns ? (
        <div>
          <span className="text-text-tertiary">Next 3 runs:</span>
          <ul className="mt-1 space-y-0.5 ml-2">
            {nextRuns.map((d, i) => (
              <li key={i} className="text-[11px] text-text-secondary">{d.toLocaleString()}</li>
            ))}
          </ul>
        </div>
      ) : nextRunAt ? (
        <div><span className="text-text-tertiary">Next run:</span> {new Date(nextRunAt).toLocaleString()}</div>
      ) : null}
    </>
  )
}
