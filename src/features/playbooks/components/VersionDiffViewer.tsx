/**
 * VersionDiffViewer — renders the structured DiffPayload from
 * GET /api/os/definition-versions/:id/diff?against=published. Unified-view
 * line list with kind-based colour and a +X/-Y summary header.
 *
 * Phase 4.3 — used in the draft editor and the diff modal.
 */
import { Badge } from '@/components/ui'
import type { DiffPayload, DiffOp } from '@/services/OsDefinitionService'

interface VersionDiffViewerProps {
  diff: DiffPayload
}

const KIND_CLASS: Record<DiffOp['kind'], string> = {
  unchanged: 'text-text-tertiary',
  added:     'bg-accent-green/10 text-accent-green',
  removed:   'bg-accent-red/10 text-accent-red',
}

const KIND_PREFIX: Record<DiffOp['kind'], string> = {
  unchanged: '  ',
  added:     '+ ',
  removed:   '- ',
}

export function VersionDiffViewer({ diff }: VersionDiffViewerProps) {
  return (
    <div className="space-y-2" data-testid="version-diff-viewer">
      <div className="flex items-center gap-2 text-xs">
        {diff.same ? (
          <Badge variant="default">No changes</Badge>
        ) : (
          <>
            <Badge variant="success">+{diff.summary.added}</Badge>
            <Badge variant="error">−{diff.summary.removed}</Badge>
            <span className="text-text-tertiary">
              {diff.summary.unchanged} unchanged
            </span>
          </>
        )}
        {diff.base ? (
          <span className="text-text-tertiary ml-auto">
            v{diff.base.version_number} → v{diff.head.version_number}
          </span>
        ) : (
          <span className="text-text-tertiary ml-auto">
            no published baseline → v{diff.head.version_number}
          </span>
        )}
      </div>

      <pre className="text-xs font-mono bg-bg-tertiary/30 rounded p-3 overflow-auto max-h-[60vh]" data-testid="version-diff-pre">
        {diff.lines.map((op, i) => (
          <div key={i} className={KIND_CLASS[op.kind]} data-testid={`diff-line-${op.kind}`}>
            <span className="select-none">{KIND_PREFIX[op.kind]}</span>
            {op.line || ' '}
          </div>
        ))}
      </pre>
    </div>
  )
}
