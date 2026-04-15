/**
 * HistoryView — paginated reverse-chronological list of past job runs.
 *
 * First-class calendar view alongside Day / 4-Day / Week / Month / Agenda.
 * Filterable by project, type, status, date range; clicking a row opens the
 * existing JobDetailPanel overlay (07c) with the job's full context.
 *
 * Backend pagination via getHistory() — limit default 50, max 200.
 *
 * @module features/calendar/HistoryView
 */
import { useMemo, useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useElapsedTime } from '@/hooks/useElapsedTime'
import { formatDuration } from '@/utils/duration'
import { ProjectPill } from '@/components/ui/ProjectPill'
import { getStatusFill } from '@/components/ui/StatusFill'
import { getHistory, getJob, type HistoryRun, type WorkQueueJob } from '@/services/WorkQueueService'
import { listPipelineProjects } from '@/services/ProjectService'
import { formatDateTime } from '@/services/dateTimeFormat'
import { Select } from '@/components/ui/Select'

const PAGE_SIZE = 50

interface HistoryViewProps {
  /** When the user clicks a row, open the existing detail overlay with this job. */
  onSelectJob: (job: WorkQueueJob) => void
  /** Optional pre-set filter (e.g. month-view failure dot click → "show today's failures"). */
  initialDateKey?: string | null
  /** Pixels available for the scrollable list — passed from CalendarPage's hook. */
  availableHeight?: number | null
}

type StatusFilter = 'all' | 'completed' | 'failed'
type TypeFilter = 'all' | 'task' | 'pipeline' | 'scan' | 'general' | 'system'

/** Compute Brisbane-local YYYY-MM-DD bounds for the period filter. */
function periodToRange(period: 'today' | 'week' | 'month' | 'all'): { since?: string; until?: string } {
  if (period === 'all') return {}
  const now = new Date()
  if (period === 'today') {
    const tzFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit' })
    const today = tzFmt.format(now)
    return {
      since: new Date(`${today}T00:00:00+10:00`).toISOString(),
      until: new Date(`${today}T23:59:59.999+10:00`).toISOString(),
    }
  }
  if (period === 'week') {
    const start = new Date(now); start.setDate(start.getDate() - 7); start.setHours(0, 0, 0, 0)
    return { since: start.toISOString(), until: now.toISOString() }
  }
  // month
  const start = new Date(now); start.setDate(start.getDate() - 30); start.setHours(0, 0, 0, 0)
  return { since: start.toISOString(), until: now.toISOString() }
}

export function HistoryView({ onSelectJob, initialDateKey, availableHeight }: HistoryViewProps): JSX.Element {
  // Filter state
  const [period, setPeriod] = useState<'today' | 'week' | 'month' | 'all'>(initialDateKey ? 'today' : 'week')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(initialDateKey ? 'failed' : 'all')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [projectFilter, setProjectFilter] = useState<string>('')
  const [page, setPage] = useState(0)

  // Project picker — use the same source as the schedule dialog so options match.
  const projectsQ = useQuery({
    queryKey: ['pipeline-projects'],
    queryFn: () => listPipelineProjects(),
    staleTime: 5 * 60_000,
  })
  const projectOptions = useMemo(() => [
    { value: '', label: 'All projects' },
    ...(projectsQ.data?.projects ?? []).map((p) => ({ value: p.id, label: p.name })),
  ], [projectsQ.data])

  // If the parent passed a specific day (e.g. via failure-dot click on month
  // view), override the date range to that single day.
  const dateRange = useMemo(() => {
    if (initialDateKey) {
      return {
        since: new Date(`${initialDateKey}T00:00:00+10:00`).toISOString(),
        until: new Date(`${initialDateKey}T23:59:59.999+10:00`).toISOString(),
      }
    }
    return periodToRange(period)
  }, [initialDateKey, period])

  const filters = useMemo(() => ({
    status: statusFilter === 'all' ? undefined : statusFilter,
    type: typeFilter === 'all' ? undefined : typeFilter,
    project_id: projectFilter || undefined,
    since: dateRange.since,
    until: dateRange.until,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  }), [statusFilter, typeFilter, projectFilter, dateRange, page])

  const histQ = useQuery({
    queryKey: ['work-queue-history', filters],
    queryFn: () => getHistory(filters),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })

  const items = histQ.data?.items ?? []
  const total = histQ.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const handleRowClick = async (run: HistoryRun): Promise<void> => {
    // We have the run row but the parent panel expects a WorkQueueJob — fetch.
    try {
      const { job } = await getJob(run.job_id)
      if (job) onSelectJob(job)
    } catch {
      // swallow — UX-wise the row click does nothing if the job is gone
    }
  }

  // Sensible min-height so the body doesn't collapse before availableHeight measures.
  const containerStyle = availableHeight != null
    ? { maxHeight: availableHeight, height: availableHeight }
    : { minHeight: '60vh' }

  return (
    <div className="bg-bg-secondary border border-border-subtle rounded-xl overflow-hidden flex flex-col" style={containerStyle}>
      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-border-subtle shrink-0">
        <FilterGroup
          label="Period"
          options={[{ v: 'today', l: 'Today' }, { v: 'week', l: '7 days' }, { v: 'month', l: '30 days' }, { v: 'all', l: 'All' }]}
          value={period}
          onChange={(v) => { setPeriod(v as typeof period); setPage(0) }}
          disabled={!!initialDateKey}
        />
        <FilterGroup
          label="Status"
          options={[{ v: 'all', l: 'All' }, { v: 'completed', l: 'Completed' }, { v: 'failed', l: 'Failed' }]}
          value={statusFilter}
          onChange={(v) => { setStatusFilter(v as StatusFilter); setPage(0) }}
        />
        <FilterGroup
          label="Type"
          options={[
            { v: 'all', l: 'All' },
            { v: 'task', l: 'Tasks' },
            { v: 'pipeline', l: 'Pipelines' },
            { v: 'scan', l: 'Scans' },
            { v: 'general', l: 'General' },
            { v: 'system', l: 'System' },
          ]}
          value={typeFilter}
          onChange={(v) => { setTypeFilter(v as TypeFilter); setPage(0) }}
        />
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-text-tertiary">Project</span>
          <div className="min-w-[180px]">
            <Select
              value={projectFilter}
              onChange={(v) => { setProjectFilter(v); setPage(0) }}
              options={projectOptions}
              size="sm"
            />
          </div>
        </div>
        <span className="ml-auto text-[11px] text-text-tertiary">
          {histQ.isLoading ? 'Loading…' : `${total.toLocaleString()} run${total === 1 ? '' : 's'}`}
        </span>
      </div>

      {/* Header row — uses the same 5-column template as the body rows below */}
      <div className="grid grid-cols-[180px_minmax(0,1fr)_90px_90px_110px] gap-3 px-4 py-2 border-b border-border-subtle bg-bg-tertiary/40 text-[10px] uppercase tracking-wider text-text-tertiary font-semibold shrink-0">
        <div>When</div>
        <div>Title</div>
        <div className="text-right">Duration</div>
        <div className="text-right">Cost</div>
        <div>Status</div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border-subtle">
        {items.length === 0 && !histQ.isLoading && (
          <div className="text-center py-16 text-text-tertiary text-sm">No runs match these filters.</div>
        )}
        {items.map((run) => (
          <HistoryRow key={run.run_id} run={run} onClick={() => handleRowClick(run)} />
        ))}
      </div>

      {/* Pagination footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-2 border-t border-border-subtle text-[11px] text-text-secondary">
          <span>Page {page + 1} / {totalPages}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="w-7 h-7 flex items-center justify-center rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label="Previous page"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="w-7 h-7 flex items-center justify-center rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover disabled:opacity-30 disabled:cursor-not-allowed"
              aria-label="Next page"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Single row in the history table. */
function HistoryRow({ run, onClick }: { run: HistoryRun; onClick: () => void }): JSX.Element {
  // Live elapsed when the run is somehow still ticking (rare — safety net for jobs without completed_at)
  const liveElapsed = useElapsedTime(run.started_at, run.run_status === 'running')
  const elapsedLabel = run.duration_sec != null
    ? formatDuration(run.duration_sec)
    : (liveElapsed ?? '—')

  const fill = getStatusFill(run.run_status)
  // Use the centralized formatter — DD/MM/YYYY, HH:MM:SS am/pm en-AU.
  const startedLabel = formatDateTime(run.started_at)

  return (
    <button
      type="button"
      onClick={onClick}
      className="grid grid-cols-[180px_minmax(0,1fr)_90px_90px_110px] gap-3 items-center w-full px-4 py-2.5 text-left text-xs text-text-secondary hover:bg-bg-hover transition-colors"
    >
      <span className="font-mono tabular-nums text-text-tertiary truncate" title={startedLabel}>{startedLabel}</span>
      <div className="flex items-center gap-2 min-w-0">
        <ProjectPill projectId={run.project_id} variant="dot" />
        <span className="truncate text-text-primary font-medium" title={run.title}>{run.title}</span>
      </div>
      <span className="text-right font-mono tabular-nums">{elapsedLabel}</span>
      <span className="text-right font-mono tabular-nums">{run.actual_cost_usd > 0 ? `$${run.actual_cost_usd.toFixed(2)}` : '—'}</span>
      <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] capitalize justify-self-start', fill.fill, fill.border)}>
        <span className={cn('w-1.5 h-1.5 rounded-full', fill.dot)} aria-hidden />
        {run.run_status}
      </span>
    </button>
  )
}

/** Pill-style filter group used in the header. */
function FilterGroup<T extends string>({ label, options, value, onChange, disabled }: {
  label: string
  options: { v: T; l: string }[]
  value: T
  onChange: (v: T) => void
  disabled?: boolean
}): JSX.Element {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] uppercase tracking-wider text-text-tertiary">{label}</span>
      <div className={cn('flex bg-bg-tertiary rounded-md p-0.5', disabled && 'opacity-50 pointer-events-none')}>
        {options.map((opt) => (
          <button
            key={opt.v}
            type="button"
            onClick={() => onChange(opt.v)}
            className={cn(
              'px-2.5 py-1 rounded text-[11px] font-medium transition-colors',
              value === opt.v ? 'bg-bg-secondary text-accent-cyan shadow-sm' : 'text-text-tertiary hover:text-text-primary',
            )}
          >
            {opt.l}
          </button>
        ))}
      </div>
    </div>
  )
}
