/**
 * Diff viewer for proposed file changes. Shows per-definition diffs
 * with green/red colouring and Approve/Reject per file. The "Apply"
 * button creates draft versions for approved files.
 *
 * Used inside CollapsibleStage in the review flow — no outer Card
 * wrapper needed.
 *
 * Pass 4 polish.
 */
import { useState } from 'react'
import { CheckCircle2, XCircle, AlertTriangle, FileText } from 'lucide-react'
import { Button } from '@/components/ui'
import type { GenerateChangesResponse, DefinitionChangeProposal } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  changes: GenerateChangesResponse
  onBack: () => void
  onApprove: (approvedDefinitionIds: string[]) => Promise<void>
  isApproving?: boolean
  isVerified?: boolean
}

export function ChangesDiffViewer({ changes, onApprove, isApproving, isVerified = false }: Props) {
  const [decisions, setDecisions] = useState<Record<string, 'approved' | 'rejected' | null>>(() => {
    const init: Record<string, 'approved' | 'rejected' | null> = {}
    for (const c of changes.changes) init[c.definition_id] = null
    return init
  })

  const approvedCount = Object.values(decisions).filter((d) => d === 'approved').length

  return (
    <div className="space-y-3">
      {/* Per-definition diffs */}
      {changes.changes.map((change) => (
        <DefinitionDiffCard
          key={change.definition_id}
          change={change}
          decision={decisions[change.definition_id]}
          onDecision={(d) => setDecisions((prev) => ({ ...prev, [change.definition_id]: d }))}
        />
      ))}

      {/* Apply bar */}
      {approvedCount > 0 && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-accent-green/20 bg-accent-green/5">
          <span className="text-xs text-text-secondary">
            <span className="font-medium tabular-nums">{approvedCount}</span> file{approvedCount !== 1 ? 's' : ''} approved
            {!isVerified && <span className="text-accent-amber ml-2">— verify changes first</span>}
          </span>
          <Button
            variant="primary" size="sm"
            onClick={() => {
              const ids = Object.entries(decisions).filter(([, d]) => d === 'approved').map(([id]) => id)
              onApprove(ids)
            }}
            disabled={isApproving || !isVerified}
          >
            <CheckCircle2 size={14} className="mr-1" />
            {isApproving ? 'Applying…' : `Apply ${approvedCount} Change${approvedCount !== 1 ? 's' : ''}`}
          </Button>
        </div>
      )}
    </div>
  )
}

function DefinitionDiffCard({ change, decision, onDecision }: {
  change: DefinitionChangeProposal
  decision: 'approved' | 'rejected' | null
  onDecision: (d: 'approved' | 'rejected' | null) => void
}) {
  const hasError = !change.edited && change.error
  const addedCount = change.diff?.filter((l) => l.kind === 'added').length ?? 0
  const removedCount = change.diff?.filter((l) => l.kind === 'removed').length ?? 0

  return (
    <div className={cn(
      'rounded-xl border overflow-hidden transition-colors',
      decision === 'approved' && 'ring-1 ring-accent-green/40',
      decision === 'rejected' && 'ring-1 ring-accent-red/30 opacity-60',
      !decision && 'border-border',
    )}>
      {/* File header */}
      <div className="px-4 py-2.5 bg-bg-tertiary/30 border-b border-border/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <FileText size={14} className="text-text-tertiary shrink-0" />
          <span className="text-xs font-semibold text-text-primary truncate">{change.definition_title}</span>
          <span className="text-[10px] font-mono text-text-tertiary bg-bg-tertiary px-1.5 py-0.5 rounded">{change.definition_key}</span>
        </div>
        <div className="flex items-center gap-2">
          {!hasError && (
            <>
              <span className="text-[10px] text-accent-green tabular-nums">+{addedCount}</span>
              <span className="text-[10px] text-accent-red tabular-nums">-{removedCount}</span>
            </>
          )}
          {/* Approve / Reject buttons inline in header */}
          {change.edited && (
            <div className="flex items-center gap-1 ml-2">
              <button type="button" onClick={() => onDecision(decision === 'approved' ? null : 'approved')}
                className={cn('p-1 rounded transition-colors', decision === 'approved' ? 'text-accent-green bg-accent-green/15' : 'text-text-tertiary hover:text-accent-green')}>
                <CheckCircle2 size={16} />
              </button>
              <button type="button" onClick={() => onDecision(decision === 'rejected' ? null : 'rejected')}
                className={cn('p-1 rounded transition-colors', decision === 'rejected' ? 'text-accent-red bg-accent-red/15' : 'text-text-tertiary hover:text-accent-red')}>
                <XCircle size={16} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Error */}
      {hasError && (
        <div className="px-4 py-3 flex items-center gap-2 text-accent-red">
          <AlertTriangle size={14} />
          <span className="text-xs">{change.error}</span>
        </div>
      )}

      {/* Diff */}
      {change.diff && (
        <div className="overflow-x-auto max-h-[40vh] overflow-y-auto">
          <table className="w-full text-[11px] font-mono leading-relaxed">
            <tbody>
              {change.diff.map((line, i) => (
                <tr key={i} className={cn(
                  line.kind === 'added' && 'bg-accent-green/10',
                  line.kind === 'removed' && 'bg-accent-red/10',
                )}>
                  <td className={cn(
                    'w-6 text-right pr-2 select-none border-r border-border/30',
                    line.kind === 'added' ? 'text-accent-green/60' : line.kind === 'removed' ? 'text-accent-red/60' : 'text-text-tertiary/40',
                  )}>
                    {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                  </td>
                  <td className={cn(
                    'px-3 py-0.5 whitespace-pre-wrap',
                    line.kind === 'added' ? 'text-accent-green' : line.kind === 'removed' ? 'text-accent-red line-through opacity-70' : 'text-text-secondary',
                  )}>
                    {line.line || '\u00A0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
