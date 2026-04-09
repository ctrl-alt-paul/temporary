/**
 * Expandable row showing attempt detail. Collapsed: status pill, engine,
 * model, cost, started_at. Expanded: artifact list (type + storage hint +
 * excerpt) and the latest validation result summary if scoped to a
 * specific definition.
 *
 * Phase 4.2 — used in the Evidence tab on the Playbooks detail page and
 * (via plain attempt summary) in the recent-failures rollup on the
 * Validation tab.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, ChevronDown } from 'lucide-react'
import { Badge, Skeleton } from '@/components/ui'
import { getAttemptDetail } from '@/services/OsDefinitionService'
import type {
  OsAttemptSummary,
  OsAttemptForDefinition,
  OsAttemptStatus,
} from '@/services/OsDefinitionService'
import { DriftClassificationBadge } from './DriftClassificationBadge'

interface AttemptRowProps {
  attempt: OsAttemptSummary | OsAttemptForDefinition
}

const STATUS_VARIANT: Record<OsAttemptStatus, 'success' | 'error' | 'warning' | 'default'> = {
  completed: 'success',
  failed: 'error',
  partial: 'warning',
  cancelled: 'default',
  running: 'default',
}

export function AttemptRow({ attempt }: AttemptRowProps) {
  const [expanded, setExpanded] = useState(false)
  const resultSummary = (attempt as OsAttemptForDefinition).result_summary ?? null

  return (
    <div
      className="border-b border-border/60 last:border-b-0"
      data-testid="attempt-row"
    >
      <button
        type="button"
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-bg-tertiary/30 transition-colors"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        {expanded
          ? <ChevronDown size={14} className="text-text-tertiary flex-shrink-0" />
          : <ChevronRight size={14} className="text-text-tertiary flex-shrink-0" />}
        <Badge variant={STATUS_VARIANT[attempt.status]} dot>{attempt.status}</Badge>
        <span className="text-xs text-text-secondary truncate flex-1 min-w-0">
          {attempt.engine_name ?? attempt.engine_type ?? '—'}
          {attempt.model_used && (
            <span className="text-text-tertiary ml-2">{attempt.model_used}</span>
          )}
        </span>
        {resultSummary && (
          <DriftClassificationBadge classification={resultSummary.latest_classification} />
        )}
        <span className="text-xs text-text-tertiary flex-shrink-0">
          ${(attempt.cost_usd ?? 0).toFixed(3)}
        </span>
        <span className="text-xs text-text-tertiary flex-shrink-0 hidden sm:block">
          {formatDate(attempt.started_at)}
        </span>
      </button>

      {expanded && <ExpandedDetail attemptId={attempt.id} attempt={attempt} />}
    </div>
  )
}

interface ExpandedDetailProps {
  attemptId: string
  attempt: OsAttemptSummary
}

function ExpandedDetail({ attemptId, attempt }: ExpandedDetailProps) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-attempt-detail', attemptId],
    queryFn: () => getAttemptDetail(attemptId),
  })

  return (
    <div className="px-10 pb-4 pt-1 text-xs space-y-3" data-testid="attempt-row-expanded">
      {attempt.summary && (
        <p className="text-text-secondary italic">{attempt.summary}</p>
      )}

      {isLoading && <Skeleton className="h-16 w-full" />}

      {error && (
        <p className="text-accent-red">Failed to load attempt details: {(error as Error).message}</p>
      )}

      {data && (
        <>
          <div>
            <p className="text-text-tertiary uppercase tracking-wide mb-1">Artifacts ({data.artifacts.length})</p>
            {data.artifacts.length === 0 ? (
              <p className="text-text-tertiary italic">No artifacts.</p>
            ) : (
              <ul className="space-y-1" data-testid="artifact-list">
                {data.artifacts.map((art) => (
                  <li key={art.id} className="flex items-center gap-2">
                    <Badge variant="info">{art.artifact_type}</Badge>
                    <span className="text-text-tertiary">{art.storage_type}</span>
                    {art.excerpt && (
                      <span className="text-text-secondary truncate flex-1 min-w-0" title={art.excerpt}>
                        {art.excerpt}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-text-tertiary uppercase tracking-wide mb-1">
              Validation results ({data.validation_results.length})
            </p>
            {data.validation_results.length === 0 ? (
              <p className="text-text-tertiary italic">No validation results recorded.</p>
            ) : (
              <ul className="space-y-1" data-testid="result-list">
                {data.validation_results.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <Badge variant={r.status === 'passed' ? 'success' : r.status === 'failed' ? 'error' : 'warning'}>
                      {r.status}
                    </Badge>
                    {r.classification && <DriftClassificationBadge classification={r.classification} />}
                    {r.summary && (
                      <span className="text-text-secondary truncate flex-1 min-w-0" title={r.summary}>
                        {r.summary}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return iso
  }
}
