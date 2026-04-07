/**
 * WorkspaceClipboard — visible clipboard status tray showing the current
 * copied/cut item with clear action. Positioned at the bottom of the tree panel.
 * @module features/workspace/WorkspaceClipboard
 */
import type { WorkspaceClipboardState } from '@/types/workspace'
import { cn } from '@/lib/utils'
import { Copy, Scissors, X, ClipboardPaste } from 'lucide-react'
import { getFileIcon } from './WorkspaceTree'

// ─── Props ──────────────────────────────────────────────────────────

interface WorkspaceClipboardTrayProps {
  clipboard: WorkspaceClipboardState | null
  onClear: () => void
  onPaste: () => void
  canPaste: boolean
  editMode: boolean
}

// ─── Component ──────────────────────────────────────────────────────

export function WorkspaceClipboardTray({ clipboard, onClear, onPaste, canPaste, editMode }: WorkspaceClipboardTrayProps) {
  if (!clipboard) return null

  const isCut = clipboard.operation === 'cut'
  const accentColor = isCut ? 'accent-amber' : 'accent-cyan'

  return (
    <div className={cn(
      'flex items-center gap-2 px-2.5 py-2 border-t transition-colors',
      `border-${accentColor}/20 bg-${accentColor}/5`,
    )}>
      {/* Operation badge */}
      <div className={cn(
        'flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider shrink-0',
        `bg-${accentColor}/15 text-${accentColor}`,
      )}>
        {isCut
          ? <Scissors className="w-3 h-3" />
          : <Copy className="w-3 h-3" />}
        {clipboard.operation}
      </div>

      {/* Item info */}
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        {clipboard.type === 'file'
          ? getFileIcon(clipboard.name)
          : <span className="text-accent-yellow/60 text-[10px]">📁</span>}
        <span className="text-[10px] text-text-secondary font-mono truncate">
          {clipboard.name}
        </span>
      </div>

      {/* Paste quick-action (if we have a target) */}
      {canPaste && editMode && (
        <button
          onClick={onPaste}
          title="Paste here"
          className="flex items-center gap-1 px-2 py-1 rounded bg-accent-green/15 text-accent-green hover:bg-accent-green/25 transition-colors text-[10px] font-medium shrink-0 min-h-[28px]"
        >
          <ClipboardPaste className="w-3 h-3" />
          <span className="hidden sm:inline">Paste</span>
        </button>
      )}

      {/* Clear clipboard */}
      <button
        onClick={onClear}
        title="Clear clipboard"
        className="p-1 rounded text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors shrink-0 min-h-[28px] min-w-[28px] flex items-center justify-center"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
