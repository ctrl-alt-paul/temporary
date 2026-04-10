/**
 * Workflow Evidence tab — aggregated attempts across every member of
 * the workflow. Each row shows the attempt's linked member, engine,
 * status, and summary.
 *
 * Pass 2.2 of the visual-parity sweep.
 */
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, EmptyState, ErrorCard, ListSkeleton, Badge } from '@/components/ui'
import { getWorkflowEvidence } from '@/services/OsWorkflowService'
import type { WorkflowEvidenceAttempt } from '@/services/OsWorkflowService'

interface Props { workflowId: string }

const STATUS_VARIANT: Record<string, 'success' | 'error' | 'warning' | 'info' | 'default'> = {
  completed: 'success',
  running: 'info',
  failed: 'error',
  partial: 'warning',
  cancelled: 'default',
}

export function WorkflowEvidenceTab({ workflowId }: Props) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-workflow-evidence', workflowId],
    queryFn: () => getWorkflowEvidence(workflowId),
  })

  if (isLoading) return <Card><CardContent className="p-4"><ListSkeleton rows={4} /></CardContent></Card>
  if (error) return <ErrorCard error={error as Error} />
  if (!data || data.attempts.length === 0) {
    return (
      <EmptyState
        message="No execution evidence yet"
        description="Attempts appear here once tasks run against this workflow's validations."
      />
    )
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-text-tertiary">
        <span className="text-text-secondary font-medium tabular-nums">{data.total_attempts}</span> total
        attempt{data.total_attempts !== 1 ? 's' : ''} linked to this workflow
      </p>
      <Card>
        <CardContent className="p-0 divide-y divide-border/60">
          {data.attempts.map((a) => (
            <EvidenceRow key={a.id} attempt={a} />
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

function EvidenceRow({ attempt }: { attempt: WorkflowEvidenceAttempt }) {
  return (
    <div className="px-4 py-3 space-y-1">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant={STATUS_VARIANT[attempt.status] ?? 'default'} dot>{attempt.status}</Badge>
        {attempt.engine_type && (
          <span className="text-[11px] text-text-tertiary">{attempt.engine_type}</span>
        )}
        {attempt.linked_member_title && (
          <span className="text-[11px] text-accent-cyan font-medium">{attempt.linked_member_title}</span>
        )}
        <span className="text-[11px] text-text-tertiary ml-auto tabular-nums">{formatDate(attempt.started_at)}</span>
      </div>
      {attempt.summary && (
        <p className="text-xs text-text-secondary line-clamp-2">{attempt.summary}</p>
      )}
      {attempt.failure_reason && (
        <p className="text-xs text-accent-red line-clamp-2">{attempt.failure_reason}</p>
      )}
    </div>
  )
}

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}
