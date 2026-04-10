/**
 * Diff viewer for proposed file changes. Shows per-file diffs with
 * green/red colouring. All-or-nothing — no per-file approve/reject.
 * Verification and approval happen in Step 3.
 */
import { FileText, AlertTriangle } from 'lucide-react'
import type { GenerateChangesResponse, DefinitionChangeProposal } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  changes: GenerateChangesResponse
}

export function ChangesDiffViewer({ changes }: Props) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-text-tertiary">
        {changes.total_definitions} file{changes.total_definitions !== 1 ? 's' : ''} with proposed edits.
        Proceed to Step 3 to verify and apply.
      </p>
      {changes.changes.map((change) => (
        <DefinitionDiffCard key={change.definition_id} change={change} />
      ))}
    </div>
  )
}

function DefinitionDiffCard({ change }: { change: DefinitionChangeProposal }) {
  const hasError = !change.edited && change.error
  const addedCount = change.diff?.filter((l) => l.kind === 'added').length ?? 0
  const removedCount = change.diff?.filter((l) => l.kind === 'removed').length ?? 0

  return (
    <div className="rounded-xl border border-border overflow-hidden">
      <div className="px-4 py-2.5 bg-bg-tertiary/30 border-b border-border/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <FileText size={14} className="text-text-tertiary shrink-0" />
          <span className="text-xs font-semibold text-text-primary truncate">{change.definition_title}</span>
          <span className="text-[10px] font-mono text-text-tertiary bg-bg-tertiary px-1.5 py-0.5 rounded">{change.definition_key}</span>
        </div>
        {!hasError && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-accent-green tabular-nums">+{addedCount}</span>
            <span className="text-[10px] text-accent-red tabular-nums">-{removedCount}</span>
          </div>
        )}
      </div>

      {hasError && (
        <div className="px-4 py-3 flex items-center gap-2 text-accent-red">
          <AlertTriangle size={14} />
          <span className="text-xs">{change.error}</span>
        </div>
      )}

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
