/**
 * TaskMetaChip — compact meta row on a task card showing the latest run's
 * specialist, tier, engine/model, duration, cost, and a link to the
 * sub-agent session. For tasks that haven't run yet, surfaces the
 * planned specialist (from department_id → role mapping) so CEO still
 * sees who's on deck.
 *
 * Spec: docs/dex/phase-e/slice-02-ui-visibility.md §5,
 *       docs/dex/phase-e/07-ui-parity.md §5.
 * @module features/project/TaskMetaChip
 */
import { useQuery } from '@tanstack/react-query'
import { Clock, DollarSign, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getTaskLatestDecision } from '@/services/TaskService'

interface Props {
  taskId: string
  /** Cue from parent — refetch more aggressively while the task is live. */
  isActive?: boolean
}

export function TaskMetaChip({ taskId, isActive = false }: Props) {
  const { data, isLoading } = useQuery({
    queryKey: ['task-latest-decision', taskId],
    queryFn: () => getTaskLatestDecision(taskId),
    staleTime: isActive ? 3_000 : 30_000,
    refetchInterval: isActive ? 3_000 : false,
  })

  if (isLoading || !data) return null

  if (!data.has_attempt) {
    const planned = data.planned
    if (!planned) return null
    return (
      <div className="flex items-center gap-1.5 text-[10px] text-text-quaternary">
        <span className="italic">Planned:</span>
        <span className="font-medium text-text-tertiary">{planned.specialist_label}</span>
      </div>
    )
  }

  const cost = data.cost_usd ?? 0
  const cents = cost >= 0.01 ? `$${cost.toFixed(2)}` : cost > 0 ? `$${cost.toFixed(4)}` : null

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-text-tertiary">
      <SpecialistChip label={data.specialist_label ?? data.specialist ?? '—'} />
      {data.tier != null && <TierChip tier={data.tier} />}
      <EngineChip engine={data.engine} model={data.model} fallbackUsed={!!data.fallback_used} />
      {data.duration_min != null && (
        <span className="inline-flex items-center gap-0.5">
          <Clock className="w-2.5 h-2.5" />
          {formatDuration(data.duration_min)}
        </span>
      )}
      {cents && (
        <span className="inline-flex items-center gap-0.5">
          <DollarSign className="w-2.5 h-2.5" />
          {cents.replace('$', '')}
        </span>
      )}
      {data.session_id && (
        <span className="text-text-quaternary font-mono" title={`Session: ${data.session_id}`}>
          session · {data.session_id.slice(0, 6)}
        </span>
      )}
    </div>
  )
}

function SpecialistChip({ label }: { label: string }) {
  return (
    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-accent-cyan/10 text-accent-cyan">
      {label}
    </span>
  )
}

function TierChip({ tier }: { tier: number }) {
  const color = tier === 1 ? 'text-accent-cyan bg-accent-cyan/10'
    : tier === 2 ? 'text-accent-amber bg-accent-amber/10'
    : 'text-text-tertiary bg-bg-tertiary'
  return (
    <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded', color)}>
      T{tier}
    </span>
  )
}

function EngineChip({ engine, model, fallbackUsed }: { engine: string | null | undefined; model: string | null | undefined; fallbackUsed: boolean }) {
  if (!engine) return null
  const shortEngine = engine === 'claude-code' ? 'CC' : engine === 'openclaw' ? 'OC' : engine === 'cursor' ? 'Cur' : engine
  const shortModel = model ?? null
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded',
        fallbackUsed ? 'bg-accent-yellow/10 text-accent-yellow' : 'bg-bg-tertiary text-text-secondary',
      )}
      title={fallbackUsed ? 'Primary was unavailable at dispatch; ran on the tier fallback.' : undefined}
    >
      <Zap className="w-2.5 h-2.5" />
      {shortEngine}{shortModel ? `/${shortModel}` : ''}
      {fallbackUsed && <span className="ml-0.5">↙</span>}
    </span>
  )
}

function formatDuration(minutes: number): string {
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`
}
