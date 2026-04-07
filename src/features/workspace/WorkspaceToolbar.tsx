/**
 * WorkspaceToolbar — breadcrumb navigation, search, read-only toggle,
 * and action buttons (new file/folder, rename, delete) for the workspace browser.
 * @module features/workspace/WorkspaceToolbar
 */
import { useState, useCallback, useRef } from 'react'
import type { WorkspaceSearchResult } from '@/types/workspace'
import { searchWorkspace } from '@/services/WorkspaceService'
import { cn } from '@/lib/utils'
import {
  Search, X, ChevronRight, Home,
  Lock, Unlock, FilePlus, FolderPlus, Pencil, Trash2,
  Folder, FileText,
} from 'lucide-react'

// ─── Breadcrumbs ────────────────────────────────────────────────────

interface BreadcrumbsProps {
  currentPath: string | null
  onNavigate: (path: string) => void
  compact?: boolean
}

function Breadcrumbs({ currentPath, onNavigate, compact }: BreadcrumbsProps) {
  const segments = currentPath ? currentPath.split('/').filter(Boolean) : []

  return (
    <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto text-[11px] scrollbar-none">
      <button
        onClick={() => onNavigate('')}
        className="flex items-center gap-1 px-1.5 py-0.5 rounded text-text-secondary hover:text-accent-cyan hover:bg-bg-tertiary transition-colors shrink-0"
      >
        <Home className="w-3 h-3" />
        {!compact && <span>~/.openclaw</span>}
      </button>
      {segments.map((seg, i) => {
        const path = segments.slice(0, i + 1).join('/')
        const isLast = i === segments.length - 1
        return (
          <span key={path} className="flex items-center gap-0.5 shrink-0">
            <ChevronRight className="w-3 h-3 text-text-tertiary/40" />
            <button
              onClick={() => onNavigate(path)}
              className={cn(
                'px-1.5 py-0.5 rounded transition-colors truncate max-w-[120px]',
                isLast ? 'text-text-primary font-medium' : 'text-text-secondary hover:text-accent-cyan hover:bg-bg-tertiary',
              )}
            >
              {seg}
            </button>
          </span>
        )
      })}
    </div>
  )
}

// ─── Search Dropdown ────────────────────────────────────────────────

interface SearchBoxProps {
  onSelect: (path: string, type: 'file' | 'dir') => void
  onQueryChange: (q: string) => void
}

function SearchBox({ onSelect, onQueryChange }: SearchBoxProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<WorkspaceSearchResult[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>()

  const doSearch = useCallback(async (q: string) => {
    if (q.length < 2) { setResults([]); setOpen(false); return }
    setLoading(true)
    try {
      const res = await searchWorkspace(q)
      setResults(res)
      setOpen(res.length > 0)
    } catch { setResults([]); setOpen(false) }
    finally { setLoading(false) }
  }, [])

  const handleChange = useCallback((value: string) => {
    setQuery(value)
    onQueryChange(value)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => doSearch(value), 300)
  }, [doSearch, onQueryChange])

  const handleSelect = useCallback((item: WorkspaceSearchResult) => {
    onSelect(item.path, item.type)
    setOpen(false)
    setQuery('')
    onQueryChange('')
  }, [onSelect, onQueryChange])

  const handleClear = useCallback(() => {
    setQuery('')
    setResults([])
    setOpen(false)
    onQueryChange('')
    inputRef.current?.focus()
  }, [onQueryChange])

  return (
    <div className="relative">
      <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-bg-tertiary/60 border border-border/50 focus-within:border-accent-cyan/40 transition-colors">
        <Search className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
        <input
          ref={inputRef}
          value={query}
          onChange={e => handleChange(e.target.value)}
          onFocus={() => { if (results.length > 0) setOpen(true) }}
          placeholder="Search files..."
          className="bg-transparent text-xs text-text-primary placeholder:text-text-tertiary outline-none w-full min-w-[80px]"
        />
        {query && (
          <button onClick={handleClear} className="text-text-tertiary hover:text-text-primary">
            <X className="w-3 h-3" />
          </button>
        )}
        {loading && <div className="w-3 h-3 border border-accent-cyan/40 border-t-accent-cyan rounded-full animate-spin" />}
      </div>

      {open && results.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-bg-secondary border border-border rounded-lg shadow-lg max-h-[240px] overflow-y-auto z-50">
          {results.map(item => (
            <button
              key={item.path}
              onClick={() => handleSelect(item)}
              className="flex items-center gap-2 w-full px-3 py-2 text-left text-xs hover:bg-bg-tertiary transition-colors"
            >
              {item.type === 'dir'
                ? <Folder className="w-3.5 h-3.5 text-accent-yellow/60 shrink-0" />
                : <FileText className="w-3.5 h-3.5 text-text-tertiary shrink-0" />}
              <span className="truncate text-text-secondary font-mono">{item.path}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Toolbar ────────────────────────────────────────────────────────

interface WorkspaceToolbarProps {
  currentPath: string | null
  editMode: boolean
  selectedPath: string | null
  onNavigate: (path: string) => void
  onSearchSelect: (path: string, type: 'file' | 'dir') => void
  onSearchQueryChange: (q: string) => void
  onToggleEditMode: () => void
  onNewFile: () => void
  onNewFolder: () => void
  onRename: () => void
  onDelete: () => void
  compact?: boolean
}

export function WorkspaceToolbar({
  currentPath, editMode, selectedPath,
  onNavigate, onSearchSelect, onSearchQueryChange, onToggleEditMode,
  onNewFile, onNewFolder, onRename, onDelete, compact,
}: WorkspaceToolbarProps) {
  const hasSelection = !!selectedPath

  return (
    <div className="flex flex-col gap-2 px-3 py-2 border-b border-border/50 bg-bg-secondary/60 shrink-0">
      {/* Row 1: Breadcrumbs + Search */}
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <Breadcrumbs currentPath={currentPath} onNavigate={onNavigate} compact={compact} />
        </div>
        <div className="w-[180px] sm:w-[220px] shrink-0">
          <SearchBox onSelect={onSearchSelect} onQueryChange={onSearchQueryChange} />
        </div>
      </div>

      {/* Row 2: Edit toggle + Actions */}
      <div className="flex items-center gap-2">
        {/* Read-only toggle */}
        <button
          onClick={onToggleEditMode}
          className={cn(
            'flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-all min-h-[32px]',
            editMode
              ? 'bg-accent-amber/15 text-accent-amber border border-accent-amber/30 shadow-[0_0_8px_rgba(255,170,0,0.15)]'
              : 'bg-bg-tertiary text-text-secondary border border-border/50 hover:text-text-primary hover:bg-bg-hover',
          )}
        >
          {editMode ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          {editMode ? 'Editing' : 'Read Only'}
        </button>

        {/* Action buttons — only visible in edit mode */}
        {editMode && (
          <div className="flex items-center gap-1 ml-1">
            <button
              onClick={onNewFile}
              title="New file"
              className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-accent-green/10 text-accent-green hover:bg-accent-green/20 transition-colors text-[10px] font-medium min-h-[32px]"
            >
              <FilePlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">File</span>
            </button>
            <button
              onClick={onNewFolder}
              title="New folder"
              className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-accent-purple/10 text-accent-purple hover:bg-accent-purple/20 transition-colors text-[10px] font-medium min-h-[32px]"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Folder</span>
            </button>
            {hasSelection && (
              <>
                <button
                  onClick={onRename}
                  title="Rename"
                  className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-accent-blue/10 text-accent-blue hover:bg-accent-blue/20 transition-colors text-[10px] font-medium min-h-[32px]"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Rename</span>
                </button>
                <button
                  onClick={onDelete}
                  title="Delete"
                  className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-accent-red/10 text-accent-red hover:bg-accent-red/20 transition-colors text-[10px] font-medium min-h-[32px]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
