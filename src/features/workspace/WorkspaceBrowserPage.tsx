/**
 * WorkspaceBrowserPage — full-page workspace file browser rooted at ~/.openclaw.
 * Three-breakpoint responsive design: narrow mobile (<500px), wide mobile (500–768px), desktop (>768px).
 * Default state is read-only; toggle enables editing, creating, renaming, deleting.
 * Includes internal clipboard (copy/cut/paste/duplicate) with context menu and clipboard tray.
 * @module features/workspace/WorkspaceBrowserPage
 */
import { useState, useCallback, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getWorkspaceTree,
  writeWorkspaceFile,
  createWorkspaceFolder,
  renameWorkspaceItem,
  deleteWorkspaceItem,
  copyWorkspaceItem,
  moveWorkspaceItem,
  duplicateWorkspaceItem,
  checkWorkspaceConflict,
} from '@/services/WorkspaceService'
import type { WorkspaceClipboardState } from '@/types/workspace'
import { useViewportClass } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import { HardDrive, FileText, ChevronLeft, X, AlertCircle } from 'lucide-react'

import { WorkspaceTree } from './WorkspaceTree'
import { WorkspaceFileViewer } from './WorkspaceFileViewer'
import { WorkspaceToolbar } from './WorkspaceToolbar'
import { WorkspaceClipboardTray } from './WorkspaceClipboard'
import { WorkspaceContextMenu } from './WorkspaceContextMenu'
import {
  NewFileDialog, NewFolderDialog, RenameDialog, DeleteDialog,
  ConflictDialog,
} from './WorkspaceDialogs'
import type { ConflictResolution } from './WorkspaceDialogs'

// ─── Main Page ──────────────────────────────────────────────────────

export default function WorkspaceBrowserPage() {
  const queryClient = useQueryClient()
  const viewport = useViewportClass()
  const isDesktop = viewport === 'desktop'
  const isNarrow = viewport === 'narrow-mobile'

  // ─── State ──────────────────────────────────────────────────────

  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [selectedType, setSelectedType] = useState<'file' | 'dir' | null>(null)
  const [editMode, setEditMode] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // Mobile: track whether we're viewing a file (shows file panel full-screen)
  const [mobileShowFile, setMobileShowFile] = useState(false)

  // Dialog states
  const [showNewFile, setShowNewFile] = useState(false)
  const [showNewFolder, setShowNewFolder] = useState(false)
  const [showRename, setShowRename] = useState(false)
  const [showDelete, setShowDelete] = useState(false)

  // Clipboard state
  const [clipboard, setClipboard] = useState<WorkspaceClipboardState | null>(null)

  // Context menu state
  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean; x: number; y: number
    path: string; type: 'file' | 'dir'
  }>({ open: false, x: 0, y: 0, path: '', type: 'file' })

  // Conflict dialog state
  const [conflict, setConflict] = useState<{
    open: boolean; name: string; type: 'file' | 'dir'
    operation: 'copy' | 'move'; src: string; dest: string
    targetDir: string
  }>({ open: false, name: '', type: 'file', operation: 'copy', src: '', dest: '', targetDir: '' })

  // Paste error banner (auto-dismissed after 5s)
  const [pasteError, setPasteError] = useState<string | null>(null)
  useEffect(() => {
    if (!pasteError) return
    const t = setTimeout(() => setPasteError(null), 5000)
    return () => clearTimeout(t)
  }, [pasteError])

  // ─── Splitter (desktop only) ────────────────────────────────────

  const SPLITTER_KEY = 'workspace-splitter-width'
  const SPLITTER_MIN = 180
  const SPLITTER_MAX = 480
  const SPLITTER_DEFAULT = 256 // w-64

  const [treeWidth, setTreeWidth] = useState(() => {
    try {
      const stored = localStorage.getItem(SPLITTER_KEY)
      if (stored) {
        const n = Number(stored)
        if (n >= SPLITTER_MIN && n <= SPLITTER_MAX) return n
      }
    } catch {}
    return SPLITTER_DEFAULT
  })

  const dragging = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const handleSplitterPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    dragging.current = true
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }, [])

  const handleSplitterPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragging.current || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left
    const clamped = Math.min(SPLITTER_MAX, Math.max(SPLITTER_MIN, x))
    setTreeWidth(clamped)
  }, [])

  const handleSplitterPointerUp = useCallback(() => {
    if (!dragging.current) return
    dragging.current = false
    try { localStorage.setItem(SPLITTER_KEY, String(treeWidth)) } catch {}
  }, [treeWidth])

  // ─── Data ───────────────────────────────────────────────────────

  const { data: tree, isLoading } = useQuery({
    queryKey: ['workspace-tree'],
    queryFn: () => getWorkspaceTree(),
    staleTime: 10_000,
  })

  const refreshTree = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['workspace-tree'] })
  }, [queryClient])

  // ─── Selection ──────────────────────────────────────────────────

  const handleSelect = useCallback((path: string, type: 'file' | 'dir') => {
    setSelectedPath(path)
    setSelectedType(type)
    if (type === 'file' && !isDesktop) {
      setMobileShowFile(true)
    }
  }, [isDesktop])

  const handleSearchSelect = useCallback((path: string, type: 'file' | 'dir') => {
    setSelectedPath(path)
    setSelectedType(type)
    if (type === 'file' && !isDesktop) {
      setMobileShowFile(true)
    }
  }, [isDesktop])

  const handleNavigate = useCallback((path: string) => {
    setSelectedPath(path || null)
    setSelectedType(path ? 'dir' : null)
    setMobileShowFile(false)
  }, [])

  const handleMobileBack = useCallback(() => {
    setMobileShowFile(false)
  }, [])

  // ─── Mutating operations ────────────────────────────────────────

  const getBasePath = useCallback(() => {
    if (!selectedPath) return ''
    if (selectedType === 'dir') return selectedPath
    const parts = selectedPath.split('/')
    return parts.slice(0, -1).join('/')
  }, [selectedPath, selectedType])

  /** For context menu: get the base path relative to a specific target. */
  const getBasePathFor = useCallback((path: string, type: 'file' | 'dir') => {
    if (type === 'dir') return path
    const parts = path.split('/')
    return parts.slice(0, -1).join('/')
  }, [])

  const handleCreateFile = useCallback(async (fullPath: string) => {
    const result = await writeWorkspaceFile(fullPath, '')
    if (!result.ok) throw new Error(result.error)
    refreshTree()
    setSelectedPath(fullPath)
    setSelectedType('file')
  }, [refreshTree])

  const handleCreateFolder = useCallback(async (fullPath: string) => {
    const result = await createWorkspaceFolder(fullPath)
    if (!result.ok) throw new Error(result.error)
    refreshTree()
    setSelectedPath(fullPath)
    setSelectedType('dir')
  }, [refreshTree])

  const handleRename = useCallback(async (oldPath: string, newPath: string) => {
    const result = await renameWorkspaceItem(oldPath, newPath)
    if (!result.ok) throw new Error(result.error)
    refreshTree()
    setSelectedPath(newPath)
    // If clipboard points to renamed item, update it
    if (clipboard?.path === oldPath) {
      setClipboard(prev => prev ? { ...prev, path: newPath, name: newPath.split('/').pop() ?? '' } : null)
    }
  }, [refreshTree, clipboard])

  const handleDelete = useCallback(async (path: string) => {
    const result = await deleteWorkspaceItem(path)
    if (!result.ok) throw new Error(result.error)
    refreshTree()
    setSelectedPath(null)
    setSelectedType(null)
    setMobileShowFile(false)
    // If deleted item was on clipboard, clear it
    if (clipboard?.path === path) setClipboard(null)
  }, [refreshTree, clipboard])

  // ─── Clipboard operations ──────────────────────────────────────

  const handleCopy = useCallback((path: string, type: 'file' | 'dir') => {
    const name = path.split('/').pop() ?? path
    setClipboard({ operation: 'copy', path, type, name })
  }, [])

  const handleCut = useCallback((path: string, type: 'file' | 'dir') => {
    const name = path.split('/').pop() ?? path
    setClipboard({ operation: 'cut', path, type, name })
  }, [])

  const handleClearClipboard = useCallback(() => {
    setClipboard(null)
  }, [])

  /** Execute paste at a given target directory, handling conflicts. */
  const executePaste = useCallback(async (targetDir: string, overwrite = false) => {
    if (!clipboard) return
    const srcName = clipboard.name
    const dest = targetDir ? `${targetDir}/${srcName}` : srcName

    if (!overwrite) {
      const check = await checkWorkspaceConflict(dest)
      if (check.exists) {
        setConflict({
          open: true,
          name: srcName,
          type: check.type ?? 'file',
          operation: clipboard.operation === 'cut' ? 'move' : 'copy',
          src: clipboard.path,
          dest,
          targetDir,
        })
        return
      }
    }

    const result = clipboard.operation === 'cut'
      ? await moveWorkspaceItem(clipboard.path, dest, overwrite)
      : await copyWorkspaceItem(clipboard.path, dest, overwrite)

    if (!result.ok) throw new Error(result.error ?? 'Paste failed')

    // Cut clears clipboard after move; copy keeps it
    if (clipboard.operation === 'cut') setClipboard(null)
    refreshTree()
    setSelectedPath(dest)
    setSelectedType(clipboard.type)
  }, [clipboard, refreshTree])

  /** Paste into the currently selected/focused directory. */
  const handlePaste = useCallback(async () => {
    const targetDir = getBasePath()
    try {
      await executePaste(targetDir)
    } catch (err: any) {
      setPasteError(err.message ?? 'Paste failed')
    }
  }, [executePaste, getBasePath])

  /** Paste targeting a specific directory (from context menu). */
  const handlePasteAt = useCallback(async (path: string, type: 'file' | 'dir') => {
    const targetDir = getBasePathFor(path, type)
    try {
      await executePaste(targetDir)
    } catch (err: any) {
      setPasteError(err.message ?? 'Paste failed')
    }
  }, [executePaste, getBasePathFor])

  /** Build a "(copy)" / "(copy 2)" suffixed destination path. */
  const buildSuffixedDest = useCallback(async (targetDir: string, name: string): Promise<string> => {
    const dotIdx = name.lastIndexOf('.')
    const base = dotIdx > 0 ? name.slice(0, dotIdx) : name
    const ext = dotIdx > 0 ? name.slice(dotIdx) : ''

    for (let i = 1; i <= 20; i++) {
      const suffix = i === 1 ? ' (copy)' : ` (copy ${i})`
      const candidate = `${base}${suffix}${ext}`
      const candidatePath = targetDir ? `${targetDir}/${candidate}` : candidate
      const check = await checkWorkspaceConflict(candidatePath)
      if (!check.exists) return candidatePath
    }
    // Fallback: unlikely, but use timestamped name
    const ts = Date.now()
    const fallback = `${base} (copy ${ts})${ext}`
    return targetDir ? `${targetDir}/${fallback}` : fallback
  }, [])

  /** Handle conflict resolution. */
  const handleConflictResolve = useCallback(async (resolution: ConflictResolution) => {
    if (resolution === 'cancel') {
      setConflict(prev => ({ ...prev, open: false }))
      return
    }

    try {
      if (resolution === 'replace') {
        if (!clipboard) return
        const result = clipboard.operation === 'cut'
          ? await moveWorkspaceItem(conflict.src, conflict.dest, true)
          : await copyWorkspaceItem(conflict.src, conflict.dest, true)
        if (!result.ok) throw new Error(result.error ?? 'Replace failed')
        if (clipboard.operation === 'cut') setClipboard(null)
        refreshTree()
        setSelectedPath(conflict.dest)
        setSelectedType(clipboard.type)
      } else if (resolution === 'keep-both') {
        if (!clipboard) return
        // Find a non-conflicting suffixed destination in the target directory
        const suffixedDest = await buildSuffixedDest(conflict.targetDir, conflict.name)
        const result = clipboard.operation === 'cut'
          ? await moveWorkspaceItem(conflict.src, suffixedDest, false)
          : await copyWorkspaceItem(conflict.src, suffixedDest, false)
        if (!result.ok) throw new Error(result.error ?? 'Keep-both failed')
        if (clipboard.operation === 'cut') setClipboard(null)
        refreshTree()
        setSelectedPath(suffixedDest)
        setSelectedType(clipboard.type)
      }
    } catch (err: any) {
      setPasteError(err.message ?? 'Paste failed')
    }
    setConflict(prev => ({ ...prev, open: false }))
  }, [clipboard, conflict, refreshTree, buildSuffixedDest])

  const handleDuplicate = useCallback(async (path: string) => {
    try {
      const result = await duplicateWorkspaceItem(path)
      if (!result.ok) throw new Error(result.error ?? 'Duplicate failed')
      refreshTree()
      if (result.newPath) {
        setSelectedPath(result.newPath)
        // Preserve the type of the source item
        setSelectedType(selectedType)
      }
    } catch (err: any) {
      setPasteError(err.message ?? 'Duplicate failed')
    }
  }, [refreshTree, selectedType])

  // ─── Context menu ──────────────────────────────────────────────

  const handleContextMenu = useCallback((path: string, type: 'file' | 'dir', x: number, y: number) => {
    setSelectedPath(path)
    setSelectedType(type)
    setCtxMenu({ open: true, x, y, path, type })
  }, [])

  const closeContextMenu = useCallback(() => {
    setCtxMenu(prev => ({ ...prev, open: false }))
  }, [])

  // Context menu with basePath-scoped new file/folder
  const [ctxNewFileBase, setCtxNewFileBase] = useState('')
  const [showCtxNewFile, setShowCtxNewFile] = useState(false)
  const [showCtxNewFolder, setShowCtxNewFolder] = useState(false)

  const handleCtxNewFile = useCallback(() => {
    setCtxNewFileBase(getBasePathFor(ctxMenu.path, ctxMenu.type))
    setShowCtxNewFile(true)
  }, [ctxMenu, getBasePathFor])

  const handleCtxNewFolder = useCallback(() => {
    setCtxNewFileBase(getBasePathFor(ctxMenu.path, ctxMenu.type))
    setShowCtxNewFolder(true)
  }, [ctxMenu, getBasePathFor])

  // ─── Render ─────────────────────────────────────────────────────

  const showFileViewer = selectedPath && selectedType === 'file'

  // Mobile: full-screen file view with back button
  if (!isDesktop && mobileShowFile && showFileViewer) {
    return (
      <div className="flex flex-col flex-1 min-h-0 bg-bg-primary">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border/50 bg-bg-secondary/60 shrink-0">
          <button
            onClick={handleMobileBack}
            className="flex items-center gap-1 px-2 py-1.5 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors min-h-[36px] min-w-[36px]"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="text-xs">Back</span>
          </button>
          <span className="text-xs text-text-primary font-mono truncate flex-1">
            {selectedPath.split('/').pop()}
          </span>
          {editMode && (
            <span className="text-[9px] text-accent-amber font-medium px-1.5 py-0.5 rounded bg-accent-amber/10">
              EDIT
            </span>
          )}
        </div>
        <div className="flex-1 overflow-hidden">
          <WorkspaceFileViewer
            filePath={selectedPath}
            editMode={editMode}
            onSaveSuccess={refreshTree}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-bg-primary">
      {/* Page header */}
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-border/50 bg-bg-secondary/40 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-accent-purple/15 flex items-center justify-center">
          <HardDrive className="w-4 h-4 text-accent-purple" />
        </div>
        <div>
          <h1 className="text-sm font-semibold text-text-primary">Workspace Browser</h1>
          <p className="text-[10px] text-text-tertiary">~/.openclaw</p>
        </div>
      </div>

      {/* Toolbar */}
      <WorkspaceToolbar
        currentPath={selectedPath}
        editMode={editMode}
        selectedPath={selectedPath}
        onNavigate={handleNavigate}
        onSearchSelect={handleSearchSelect}
        onSearchQueryChange={setSearchQuery}
        onToggleEditMode={() => setEditMode(m => !m)}
        onNewFile={() => setShowNewFile(true)}
        onNewFolder={() => setShowNewFolder(true)}
        onRename={() => { if (selectedPath) setShowRename(true) }}
        onDelete={() => { if (selectedPath) setShowDelete(true) }}
        compact={isNarrow}
      />

      {/* Paste error banner */}
      {pasteError && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-accent-red/10 border-b border-accent-red/20 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 text-accent-red shrink-0" />
          <p className="text-xs text-accent-red flex-1" role="alert">{pasteError}</p>
          <button
            onClick={() => setPasteError(null)}
            className="p-0.5 rounded text-accent-red/60 hover:text-accent-red transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Body: split panels (desktop) or stacked (mobile) */}
      <div
        ref={containerRef}
        className={cn('flex-1 flex overflow-hidden', isDesktop ? 'flex-row' : 'flex-col')}
        onPointerMove={isDesktop ? handleSplitterPointerMove : undefined}
        onPointerUp={isDesktop ? handleSplitterPointerUp : undefined}
      >
        {/* Tree panel */}
        <div
          className={cn(
            'border-border/50 bg-bg-secondary/40 overflow-y-auto shrink-0 flex flex-col',
            isDesktop
              ? 'border-r'
              : 'w-full border-b max-h-[50vh]',
          )}
          style={isDesktop ? { width: treeWidth } : undefined}
        >
          <div className="flex-1 overflow-y-auto">
            <WorkspaceTree
              tree={tree ?? null}
              isLoading={isLoading}
              selectedPath={selectedPath}
              onSelect={handleSelect}
              searchQuery={searchQuery}
              onContextMenu={handleContextMenu}
            />
          </div>
          {/* Clipboard tray at bottom of tree panel */}
          <WorkspaceClipboardTray
            clipboard={clipboard}
            onClear={handleClearClipboard}
            onPaste={handlePaste}
            canPaste={!!selectedPath}
            editMode={editMode}
          />
        </div>

        {/* Drag handle — desktop only */}
        {isDesktop && (
          <div
            onPointerDown={handleSplitterPointerDown}
            className="w-1 shrink-0 cursor-col-resize bg-border/30 hover:bg-accent-cyan/40 active:bg-accent-cyan/60 transition-colors"
          />
        )}

        {/* Content panel */}
        <div className="flex-1 overflow-hidden bg-bg-primary min-h-0">
          {showFileViewer ? (
            <WorkspaceFileViewer
              filePath={selectedPath}
              editMode={editMode}
              onSaveSuccess={refreshTree}
            />
          ) : (
            <div className="flex items-center justify-center h-full text-text-tertiary">
              <div className="text-center">
                <FileText className="w-8 h-8 mx-auto mb-2 opacity-30" />
                <p className="text-xs">Select a file to view</p>
                <p className="text-[10px] text-text-tertiary/50 mt-1">
                  {tree?.children?.length ?? 0} items in workspace
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Context Menu */}
      <WorkspaceContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        onClose={closeContextMenu}
        targetPath={ctxMenu.path}
        targetType={ctxMenu.type}
        editMode={editMode}
        clipboard={clipboard}
        onCopy={() => handleCopy(ctxMenu.path, ctxMenu.type)}
        onCut={() => handleCut(ctxMenu.path, ctxMenu.type)}
        onPaste={() => handlePasteAt(ctxMenu.path, ctxMenu.type)}
        onDuplicate={() => handleDuplicate(ctxMenu.path)}
        onRename={() => { setSelectedPath(ctxMenu.path); setSelectedType(ctxMenu.type); setShowRename(true) }}
        onDelete={() => { setSelectedPath(ctxMenu.path); setSelectedType(ctxMenu.type); setShowDelete(true) }}
        onNewFile={handleCtxNewFile}
        onNewFolder={handleCtxNewFolder}
      />

      {/* Dialogs */}
      <NewFileDialog
        open={showNewFile}
        onClose={() => setShowNewFile(false)}
        basePath={getBasePath()}
        onSubmit={handleCreateFile}
      />
      <NewFolderDialog
        open={showNewFolder}
        onClose={() => setShowNewFolder(false)}
        basePath={getBasePath()}
        onSubmit={handleCreateFolder}
      />
      {/* Context menu scoped new file/folder dialogs */}
      <NewFileDialog
        open={showCtxNewFile}
        onClose={() => setShowCtxNewFile(false)}
        basePath={ctxNewFileBase}
        onSubmit={handleCreateFile}
      />
      <NewFolderDialog
        open={showCtxNewFolder}
        onClose={() => setShowCtxNewFolder(false)}
        basePath={ctxNewFileBase}
        onSubmit={handleCreateFolder}
      />
      {selectedPath && (
        <>
          <RenameDialog
            open={showRename}
            onClose={() => setShowRename(false)}
            currentPath={selectedPath}
            onSubmit={handleRename}
          />
          <DeleteDialog
            open={showDelete}
            onClose={() => setShowDelete(false)}
            targetPath={selectedPath}
            targetType={selectedType ?? 'file'}
            onConfirm={handleDelete}
          />
        </>
      )}
      <ConflictDialog
        open={conflict.open}
        onClose={() => setConflict(prev => ({ ...prev, open: false }))}
        conflictName={conflict.name}
        conflictType={conflict.type}
        operation={conflict.operation}
        onResolve={handleConflictResolve}
      />
    </div>
  )
}
