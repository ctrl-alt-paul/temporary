/**
 * FileManifest — renders a file list with action indicators (created/modified/deleted).
 * @module components/project/FileManifest
 */
import type { FileManifestEntry } from '@/services/OrchestratorService'

/** Displays a list of changed files with colour-coded action indicators. */
export function FileManifest({ files }: { files: FileManifestEntry[] }) {
  if (!files || files.length === 0) return null
  const actionIcon = { created: '+', modified: '~', deleted: '-' }
  const actionColour = { created: 'text-accent-green', modified: 'text-accent-yellow', deleted: 'text-accent-red' }
  return (
    <div className="rounded-lg border border-border bg-bg-primary/40 p-3">
      <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-1">
        Files Changed ({files.length})
      </p>
      <div className="space-y-0.5 max-h-40 overflow-y-auto">
        {files.map((f, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className={`text-xs font-mono font-bold ${actionColour[f.action] || 'text-text-tertiary'}`}>
              {actionIcon[f.action] || '?'}
            </span>
            <span className="text-[10px] font-mono text-text-secondary truncate">{f.path}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
