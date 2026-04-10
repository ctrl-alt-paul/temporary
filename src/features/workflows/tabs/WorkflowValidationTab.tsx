/**
 * Workflow Validation tab — aggregated pass/fail rates + drift
 * classification across every validation definition in the workflow.
 * Also shows a per-member breakdown and recent failures.
 *
 * Pass 2.3 of the visual-parity sweep.
 */
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, EmptyState, ErrorCard, ListSkeleton, Badge } from '@/components/ui'
import { getWorkflowValidationSummary } from '@/services/OsWorkflowService'
import type { WorkflowValidationPerMember } from '@/services/OsWorkflowService'
import { DriftClassificationBadge } from '@/features/playbooks/components/DriftClassificationBadge'
import type { OsDriftClassification } from '@/services/OsDefinitionService'

interface Props { workflowId: string }

const CLASSIFICATION_ORDER: OsDriftClassification[] = [
  'execution_issue', 'playbook_gap', 'validation_gap', 'prompt_gap', 'infra_issue',
]

export function WorkflowValidationTab({ workflowId }: Props) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-workflow-validation-summary', workflowId],
    queryFn: () => getWorkflowValidationSummary(workflowId),
  })

  if (isLoading) return <Card><CardContent className="p-4"><ListSkeleton rows={4} /></CardContent></Card>
  if (error) return <ErrorCard error={error as Error} />
  if (!data) return null

  const hasResults = data.status.total > 0

  return (
    <div className="space-y-4">
      {/* Totals bar */}
      <Card>
        <CardContent className="p-4">
          <h3 className="text-sm font-semibold text-text-primary mb-3">Aggregate validation outcomes</h3>
          {!hasResults ? (
            <p className="text-xs text-text-tertiary italic">No validation runs recorded across this workflow yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard label="Passed" value={data.status.counts.passed} variant="success" />
              <StatCard label="Failed" value={data.status.counts.failed} variant="error" />
              <StatCard label="Partial" value={data.status.counts.partial} variant="warning" />
              <StatCard label="Not evaluable" value={data.status.counts.not_evaluable} variant="default" />
            </div>
          )}
          {hasResults && data.status.pass_rate != null && (
            <div className="mt-3 flex items-center gap-3">
              <div className="flex-1 h-2 rounded-full bg-bg-tertiary overflow-hidden">
                <div
                  className="h-full rounded-full bg-accent-green"
                  style={{ width: `${(data.status.pass_rate * 100).toFixed(0)}%` }}
                />
              </div>
              <span className="text-xs text-text-secondary tabular-nums font-medium">
                {(data.status.pass_rate * 100).toFixed(0)}% pass rate
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Drift classification */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <h3 className="text-sm font-semibold text-text-primary">Drift classification</h3>
          {data.classification.total_classified === 0 ? (
            <p className="text-xs text-text-tertiary italic">
              No classified failures yet.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {CLASSIFICATION_ORDER.map((c) => (
                <div key={c} className="rounded-lg border border-border bg-bg-tertiary/20 p-3 flex flex-col gap-2">
                  <DriftClassificationBadge classification={c} />
                  <span className="text-xl font-semibold text-text-primary tabular-nums">
                    {data.classification.counts[c] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Per-member breakdown */}
      {data.per_member.length > 0 && (
        <Card>
          <CardContent className="p-4 space-y-3">
            <h3 className="text-sm font-semibold text-text-primary">Per-member breakdown</h3>
            <div className="space-y-2">
              {data.per_member.map((m) => (
                <MemberStatusRow key={m.definition_id} member={m} />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recent failures */}
      <Card>
        <CardContent className="p-0">
          <div className="px-4 py-3 border-b border-border/60">
            <h3 className="text-sm font-semibold text-text-primary">Recent failures</h3>
          </div>
          {!hasResults ? (
            <EmptyState
              message="No validation runs recorded yet"
              description="Recent failures appear here once the executor records a failed result for any validation in this workflow."
            />
          ) : data.recent_failures.length === 0 ? (
            <EmptyState message="No recent failures" />
          ) : (
            <ul className="divide-y divide-border/60">
              {data.recent_failures.map((f) => (
                <li key={f.id} className="px-4 py-3 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="error" dot>failed</Badge>
                    <DriftClassificationBadge classification={f.classification as OsDriftClassification} />
                    <span className="text-[11px] text-accent-cyan font-medium">{f.member_title}</span>
                    <span className="text-[11px] text-text-tertiary ml-auto tabular-nums">{formatDate(f.created_at)}</span>
                  </div>
                  {f.summary && <p className="text-xs text-text-secondary">{f.summary}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function StatCard({ label, value, variant }: { label: string; value: number; variant: 'success' | 'error' | 'warning' | 'default' }) {
  return (
    <div className="rounded-lg border border-border bg-bg-tertiary/20 p-3">
      <Badge variant={variant} className="mb-2">{label}</Badge>
      <div className="text-xl font-semibold text-text-primary tabular-nums">{value}</div>
    </div>
  )
}

function MemberStatusRow({ member }: { member: WorkflowValidationPerMember }) {
  const total = member.status.total
  const pct = total > 0 && member.status.pass_rate != null ? (member.status.pass_rate * 100).toFixed(0) : null
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="text-xs text-text-primary font-medium truncate flex-1 min-w-0">{member.title}</span>
      <span className="text-[11px] text-text-tertiary font-mono shrink-0">{member.key}</span>
      {pct != null && (
        <span className="text-[11px] text-text-secondary tabular-nums shrink-0">{pct}% pass</span>
      )}
      <span className="text-[11px] text-text-tertiary tabular-nums shrink-0">{total} total</span>
    </div>
  )
}

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}
