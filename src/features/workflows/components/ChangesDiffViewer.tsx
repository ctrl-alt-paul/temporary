/**
 * Coloured diff viewer for proposed workflow changes (P3.5).
 *
 * Shows each affected definition with its before/after diff:
 *   - Green background for added lines
 *   - Red background for removed lines
 *   - Neutral for unchanged
 *
 * Each definition has an Approve / Reject toggle. Approving creates
 * the draft version server-side (already done by the apply call).
 * Rejecting discards the draft.
 *
 * CEO-grade visual: clean card layout, prominent file headers,
 * clear colour coding, one-click approve/reject per file.
 */
import { useState } from 'react'
import { CheckCircle2, XCircle, AlertTriangle, FileText, Wand2 } from 'lucide-react'
import { Card, CardContent, Badge, Button, EmptyState } from '@/components/ui'
import { VerifyChangesPanel } from './VerifyChangesPanel'
import type { GenerateChangesResponse, DefinitionChangeProposal, VerifyChangesResult } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  changes: GenerateChangesResponse
  onBack: () => void
  onApprove: (approvedDefinitionIds: string[]) => Promise<void>
  isApproving?: boolean
}

export function ChangesDiffViewer({ changes, onBack, onApprove, isApproving }: Props) {
  const [changesVerification, setChangesVerification] = useState<VerifyChangesResult | null>(null)
  const isVerified = !!changesVerification && !changesVerification.error

  const [decisions, setDecisions] = useState<Record<string, 'approved' | 'rejected' | null>>(() => {
    const init: Record<string, 'approved' | 'rejected' | null> = {}
    for (const c of changes.changes) init[c.definition_id] = null
    return init
  })

  const approvedCount = Object.values(decisions).filter((d) => d === 'approved').length
  const rejectedCount = Object.values(decisions).filter((d) => d === 'rejected').length
  const pendingCount = changes.changes.filter((c) => c.edited != null).length - approvedCount - rejectedCount

  return (
    <div className="space-y-4">
      {/* Header */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Wand2 size={16} className="text-accent-magenta" />
              <h3 className="text-sm font-semibold text-text-primary">Proposed Changes</h3>
              <span className="text-[11px] text-text-tertiary">
                {changes.succeeded} file{changes.succeeded !== 1 ? 's' : ''} modified
                {changes.failed > 0 && <span className="text-accent-red ml-1">· {changes.failed} failed</span>}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-3 text-[11px]">
                {approvedCount > 0 && (
                  <span className="text-accent-green font-medium">{approvedCount} approved</span>
                )}
                {rejectedCount > 0 && (
                  <span className="text-accent-red font-medium">{rejectedCount} rejected</span>
                )}
                {pendingCount > 0 && (
                  <span className="text-text-tertiary">{pendingCount} pending</span>
                )}
              </div>
              {approvedCount > 0 && isVerified && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const ids = Object.entries(decisions)
                      .filter(([, d]) => d === 'approved')
                      .map(([id]) => id)
                    onApprove(ids)
                  }}
                  disabled={isApproving}
                >
                  <CheckCircle2 size={14} className="mr-1" />
                  {isApproving ? 'Applying…' : `Apply ${approvedCount} Change${approvedCount !== 1 ? 's' : ''}`}
                </Button>
              )}
              {approvedCount > 0 && !isVerified && (
                <span className="text-[10px] text-text-tertiary">Verify changes before applying</span>
              )}
              <Button variant="secondary" size="sm" onClick={onBack}>
                Back to review
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Verify Changes panel */}
      {changes.review_id && (
        <VerifyChangesPanel
          reviewId={changes.review_id}
          changeCount={changes.succeeded}
          onVerificationComplete={setChangesVerification}
        />
      )}

      {/* Per-definition diffs */}
      {changes.changes.map((change) => (
        <DefinitionDiffCard
          key={change.definition_id}
          change={change}
          decision={decisions[change.definition_id]}
          onDecision={(d) => setDecisions((prev) => ({ ...prev, [change.definition_id]: d }))}
        />
      ))}

      {changes.changes.length === 0 && (
        <EmptyState message="No changes generated" description="The accepted recommendations did not produce any file changes." />
      )}
    </div>
  )
}

function DefinitionDiffCard({
  change, decision, onDecision,
}: {
  change: DefinitionChangeProposal
  decision: 'approved' | 'rejected' | null
  onDecision: (d: 'approved' | 'rejected' | null) => void
}) {
  const expanded = true
  const hasError = !change.edited && change.error
  const addedCount = change.diff?.filter((l) => l.kind === 'added').length ?? 0
  const removedCount = change.diff?.filter((l) => l.kind === 'removed').length ?? 0

  return (
    <Card className={cn(
      'overflow-hidden transition-colors',
      decision === 'approved' && 'ring-1 ring-accent-green/40',
      decision === 'rejected' && 'ring-1 ring-accent-red/30 opacity-60',
    )}>
      {/* File header */}
      <div className="px-4 py-3 bg-bg-tertiary/30 border-b border-border/60">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <FileText size={14} className="text-text-tertiary shrink-0" />
            <span className="text-sm font-semibold text-text-primary truncate">{change.definition_title}</span>
            <span className="text-[10px] font-mono text-text-tertiary bg-bg-tertiary px-1.5 py-0.5 rounded shrink-0">
              {change.definition_key}
            </span>
            <span className="text-[10px] text-text-tertiary shrink-0">v{change.version_number}</span>
          </div>
          <div className="flex items-center gap-2">
            {!hasError && (
              <>
                <span className="text-[10px] text-accent-green tabular-nums">+{addedCount}</span>
                <span className="text-[10px] text-accent-red tabular-nums">-{removedCount}</span>
              </>
            )}
            <Badge variant={change.edited ? 'info' : 'error'} className="text-[10px]">
              {change.recommendation_count} rec{change.recommendation_count !== 1 ? 's' : ''}
            </Badge>
          </div>
        </div>
      </div>

      {/* Error state */}
      {hasError && (
        <CardContent className="p-4">
          <div className="flex items-center gap-2 text-accent-red">
            <AlertTriangle size={14} />
            <span className="text-xs">{change.error}</span>
          </div>
        </CardContent>
      )}

      {/* Diff view */}
      {change.diff && expanded && (
        <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
          <table className="w-full text-[11px] font-mono leading-relaxed">
            <tbody>
              {change.diff.map((line, i) => (
                <tr
                  key={i}
                  className={cn(
                    line.kind === 'added' && 'bg-accent-green/10',
                    line.kind === 'removed' && 'bg-accent-red/10',
                  )}
                >
                  <td className={cn(
                    'w-6 text-right pr-2 select-none border-r border-border/30',
                    line.kind === 'added' && 'text-accent-green/60',
                    line.kind === 'removed' && 'text-accent-red/60',
                    line.kind === 'unchanged' && 'text-text-tertiary/40',
                  )}>
                    {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                  </td>
                  <td className={cn(
                    'px-3 py-0.5 whitespace-pre-wrap',
                    line.kind === 'added' && 'text-accent-green',
                    line.kind === 'removed' && 'text-accent-red line-through opacity-70',
                    line.kind === 'unchanged' && 'text-text-secondary',
                  )}>
                    {line.line || '\u00A0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Approve / Reject bar */}
      {change.edited && (
        <div className="px-4 py-3 border-t border-border/60 bg-bg-tertiary/20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {decision === 'approved' && (
              <span className="flex items-center gap-1 text-xs text-accent-green font-medium">
                <CheckCircle2 size={14} /> Approved
              </span>
            )}
            {decision === 'rejected' && (
              <span className="flex items-center gap-1 text-xs text-accent-red font-medium">
                <XCircle size={14} /> Rejected
              </span>
            )}
            {!decision && (
              <span className="text-[11px] text-text-tertiary">Review the diff above, then approve or reject</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant={decision === 'approved' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => onDecision(decision === 'approved' ? null : 'approved')}
            >
              <CheckCircle2 size={14} className="mr-1" />
              {decision === 'approved' ? 'Undo' : 'Approve'}
            </Button>
            <Button
              variant={decision === 'rejected' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => onDecision(decision === 'rejected' ? null : 'rejected')}
            >
              <XCircle size={14} className="mr-1" />
              {decision === 'rejected' ? 'Undo' : 'Reject'}
            </Button>
          </div>
        </div>
      )}
    </Card>
  )
}
