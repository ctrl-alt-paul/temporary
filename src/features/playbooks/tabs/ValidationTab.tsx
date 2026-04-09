/**
 * Validation tab — aggregate outcomes + drift classification breakdown
 * + recent failures for a definition.
 *
 * Phase 4.2 — read-only. Backed by GET /api/os/definitions/:id/validation-summary.
 */
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, EmptyState, ErrorCard, ListSkeleton, Badge } from '@/components/ui'
import { getDefinitionValidationSummary } from '@/services/OsDefinitionService'
import type { OsDriftClassification, OsValidationResult, OsAttemptSummary } from '@/services/OsDefinitionService'
import { ValidationSummaryChart } from '../components/ValidationSummaryChart'
import { DriftClassificationBadge } from '../components/DriftClassificationBadge'

interface ValidationTabProps {
  definitionId: string
}

const CLASSIFICATION_ORDER: OsDriftClassification[] = [
  'execution_issue', 'playbook_gap', 'validation_gap', 'prompt_gap', 'infra_issue',
]

export function ValidationTab({ definitionId }: ValidationTabProps) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-definition-validation-summary', definitionId],
    queryFn: () => getDefinitionValidationSummary(definitionId),
  })

  if (isLoading) {
    return <Card><CardContent className="p-4"><ListSkeleton rows={4} /></CardContent></Card>
  }
  if (error) {
    return <ErrorCard error={error as Error} />
  }
  if (!data) return null

  const hasResults = data.status.total > 0

  return (
    <div className="space-y-4">
      {/* Status breakdown chart */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <h3 className="text-sm font-semibold text-text-primary">Validation outcomes</h3>
          <ValidationSummaryChart summary={data.status} />
        </CardContent>
      </Card>

      {/* Drift classification breakdown */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <h3 className="text-sm font-semibold text-text-primary">Drift classification</h3>
          {data.classification.total_classified === 0 ? (
            <p className="text-xs text-text-tertiary italic">
              No classified failures yet — drift breakdown appears once a failed result is recorded.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2" data-testid="classification-grid">
              {CLASSIFICATION_ORDER.map((c) => (
                <ClassificationCard
                  key={c}
                  classification={c}
                  count={data.classification.counts[c] ?? 0}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent failures */}
      <Card>
        <CardContent className="p-0">
          <div className="px-4 py-3 border-b border-border/60">
            <h3 className="text-sm font-semibold text-text-primary">Recent failures</h3>
          </div>
          {!hasResults ? (
            <EmptyState
              message="No validation runs recorded yet"
              description="Recent failures appear here once the executor records a failed result for this definition."
            />
          ) : data.recent_failures.length === 0 ? (
            <EmptyState message="No recent failures" />
          ) : (
            <ul data-testid="recent-failures-list">
              {data.recent_failures.map((failure) => (
                <RecentFailureRow key={failure.id} failure={failure} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

interface ClassificationCardProps {
  classification: OsDriftClassification
  count: number
}

function ClassificationCard({ classification, count }: ClassificationCardProps) {
  return (
    <div className="rounded-lg border border-border bg-bg-tertiary/20 p-3 flex flex-col gap-2">
      <DriftClassificationBadge classification={classification} />
      <span className="text-xl font-semibold text-text-primary">{count}</span>
    </div>
  )
}

interface RecentFailureRowProps {
  failure: OsValidationResult & { attempt: OsAttemptSummary | null }
}

function RecentFailureRow({ failure }: RecentFailureRowProps) {
  return (
    <li className="px-4 py-3 border-b border-border/60 last:border-b-0 space-y-1">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="error" dot>failed</Badge>
        <DriftClassificationBadge classification={failure.classification} />
        {failure.attempt?.engine_type && (
          <span className="text-xs text-text-tertiary">{failure.attempt.engine_type}</span>
        )}
        <span className="text-xs text-text-tertiary ml-auto">{formatDate(failure.created_at)}</span>
      </div>
      {failure.summary && (
        <p className="text-xs text-text-secondary">{failure.summary}</p>
      )}
    </li>
  )
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return iso
  }
}
