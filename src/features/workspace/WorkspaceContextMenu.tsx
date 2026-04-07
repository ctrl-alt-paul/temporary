/**
 * WorkspaceContextMenu — context menu for workspace file/folder items.
 * Supports right-click (desktop), long-press (mobile), and overflow button trigger.
 * Actions: copy, cut, paste, duplicate, rename, delete, new file/folder.
 * @module features/workspace/WorkspaceContextMenu
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import type { WorkspaceClipboardState } from '@/types/workspace'
import { cn } from '@/lib/utils'
import {
  Copy, Scissors, ClipboardPaste, CopyPlus,
  Pencil, Trash2, FilePlus, FolderPlus,
} from 'lucide-react'

// ─── Types ──────────────────────────────────────────────────────────

export interface ContextMenuAction {
  id: string
  label: string
  icon: React.ReactNode
  color: string
  disabled?: boolean
  dividerAfter?: boolean
}

interface WorkspaceContextMenuProps {
  open: boolean
  x: number
  y: number
  onClose: () => void
  /** The path the menu was triggered on. */
  targetPath: string
  targetType: 'file' | 'dir'
  editMode: boolean
  clipboard: WorkspaceClipboardState | null
  onCopy: () => void
  onCut: () => void
  onPaste: () => void
  onDuplicate: () => void
  onRename: () => void
  onDelete: () => void
  onNewFile: () => void
  onNewFolder: () => void
}

// ─── Component ──────────────────────────────────────────────────────

export function WorkspaceContextMenu({
  open, x, y, onClose,
  targetPath, targetType, editMode, clipboard,
  onCopy, onCut, onPaste, onDuplicate,
  onRename, onDelete, onNewFile, onNewFolder,
}: WorkspaceContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [adjustedPos, setAdjustedPos] = useState({ x, y })

  // Adjust position to keep menu on-screen
  useEffect(() => {
    if (!open || !menuRef.current) return
    const rect = menuRef.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let ax = x, ay = y
    if (x + rect.width > vw - 8) ax = vw - rect.width - 8
    if (y + rect.height > vh - 8) ay = vh - rect.height - 8
    if (ax < 4) ax = 4
    if (ay < 4) ay = 4
    setAdjustedPos({ x: ax, y: ay })
  }, [open, x, y])

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    window.addEventListener('keydown', handleKey)
    window.addEventListener('mousedown', handleClick, true)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('mousedown', handleClick, true)
    }
  }, [open, onClose])

  if (!open) return null

  const canPaste = editMode && clipboard !== null && clipboard.path !== targetPath
  const isDir = targetType === 'dir'

  const actions: ContextMenuAction[] = [
    { id: 'copy', label: 'Copy', icon: <Copy className="w-3.5 h-3.5" />, color: 'text-accent-cyan' },
    { id: 'cut', label: 'Cut', icon: <Scissors className="w-3.5 h-3.5" />, color: 'text-accent-amber', disabled: !editMode },
    { id: 'paste', label: 'Paste', icon: <ClipboardPaste className="w-3.5 h-3.5" />, color: 'text-accent-green', disabled: !canPaste, dividerAfter: true },
    { id: 'duplicate', label: 'Duplicate', icon: <CopyPlus className="w-3.5 h-3.5" />, color: 'text-accent-purple', disabled: !editMode, dividerAfter: true },
    ...(isDir ? [
      { id: 'newFile', label: 'New File Here', icon: <FilePlus className="w-3.5 h-3.5" />, color: 'text-accent-green', disabled: !editMode },
      { id: 'newFolder', label: 'New Folder Here', icon: <FolderPlus className="w-3.5 h-3.5" />, color: 'text-accent-purple', disabled: !editMode, dividerAfter: true },
    ] : []),
    { id: 'rename', label: 'Rename', icon: <Pencil className="w-3.5 h-3.5" />, color: 'text-accent-blue', disabled: !editMode },
    { id: 'delete', label: 'Delete', icon: <Trash2 className="w-3.5 h-3.5" />, color: 'text-accent-red', disabled: !editMode },
  ]

  const handlers: Record<string, () => void> = {
    copy: onCopy, cut: onCut, paste: onPaste, duplicate: onDuplicate,
    rename: onRename, delete: onDelete, newFile: onNewFile, newFolder: onNewFolder,
  }

  const handleAction = (id: string) => {
    handlers[id]?.()
    onClose()
  }

  return (
    <div
      ref={menuRef}
      className="fixed z-[100] min-w-[180px] bg-bg-secondary border border-border rounded-lg shadow-2xl py-1 animate-fade-in"
      style={{ left: adjustedPos.x, top: adjustedPos.y }}
    >
      {actions.map(action => (
        <div key={action.id}>
          <button
            onClick={() => handleAction(action.id)}
            disabled={action.disabled}
            className={cn(
              'flex items-center gap-2.5 w-full px-3 py-2 text-left text-xs transition-colors min-h-[36px]',
              action.disabled
                ? 'text-text-tertiary/40 cursor-not-allowed'
                : `${action.color} hover:bg-bg-tertiary`,
            )}
          >
            {action.icon}
            <span>{action.label}</span>
            {action.id === 'cut' && !editMode && (
              <span className="ml-auto text-[9px] text-text-tertiary/30">read-only</span>
            )}
            {action.id === 'paste' && !canPaste && clipboard && (
              <span className="ml-auto text-[9px] text-text-tertiary/30">same item</span>
            )}
          </button>
          {action.dividerAfter && <div className="h-px bg-border/50 mx-2 my-0.5" />}
        </div>
      ))}
    </div>
  )
}

// ─── Long-press hook ─────────────────────────────────────────────────

/** Hook that fires a callback after a long press (500ms). */
export function useLongPress(onLongPress: (e: React.TouchEvent) => void, delay = 500) {
  const timerRef = useRef<ReturnType<typeof setTimeout>>()
  const firedRef = useRef(false)

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    firedRef.current = false
    timerRef.current = setTimeout(() => {
      firedRef.current = true
      onLongPress(e)
    }, delay)
  }, [onLongPress, delay])

  const onTouchEnd = useCallback(() => {
    clearTimeout(timerRef.current)
  }, [])

  const onTouchMove = useCallback(() => {
    clearTimeout(timerRef.current)
  }, [])

  /** Whether the long-press fired (use to suppress the subsequent click). */
  const didFire = useCallback(() => firedRef.current, [])

  return { onTouchStart, onTouchEnd, onTouchMove, didFire }
}
