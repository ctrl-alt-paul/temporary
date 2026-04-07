/**
 * WorkspaceTree — collapsible file tree for the workspace browser.
 * Adapted from FileExplorerDialog TreeNode pattern with workspace-specific features.
 * Includes overflow action button on each row and right-click / long-press hooks.
 * @module features/workspace/WorkspaceTree
 */
import { useCallback } from 'react'
import type { WorkspaceTreeNode } from '@/types/workspace'
import { useExpandedFolders } from '@/hooks/useExpandedFolders'
import { useLongPress } from './WorkspaceContextMenu'
import { cn } from '@/lib/utils'
import {
  ChevronRight, ChevronDown, FileText, Folder, FolderOpen,
  FileCode, FileJson, Image, File, MoreHorizontal,
} from 'lucide-react'

// ─── File icon by extension (shared with FileExplorerDialog) ────────

const CODE_EXTS = new Set(['js', 'ts', 'tsx', 'jsx', 'vue', 'svelte', 'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'css', 'scss', 'html', 'sh', 'bash'])
const JSON_EXTS = new Set(['json', 'yaml', 'yml', 'toml'])
const IMG_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'])

/** Get a colour-coded icon for a file by extension. */
function getFileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (CODE_EXTS.has(ext)) return <FileCode className="w-3.5 h-3.5 text-accent-cyan/70" />
  if (JSON_EXTS.has(ext)) return <FileJson className="w-3.5 h-3.5 text-accent-yellow/70" />
  if (IMG_EXTS.has(ext)) return <Image className="w-3.5 h-3.5 text-accent-magenta/70" />
  if (ext === 'md') return <FileText className="w-3.5 h-3.5 text-accent-green/70" />
  return <File className="w-3.5 h-3.5 text-text-tertiary" />
}

/** Format bytes to human-readable string. */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

// ─── Context menu trigger callback type ──────────────────────────────

export interface ContextMenuTrigger {
  (path: string, type: 'file' | 'dir', x: number, y: number): void
}

// ─── Tree Node ────────────────────────────────────────────────────────

interface TreeNodeProps {
  node: WorkspaceTreeNode
  depth: number
  selectedPath: string | null
  onSelect: (path: string, type: 'file' | 'dir') => void
  searchQuery?: string
  isExpanded: (path: string) => boolean
  onToggle: (path: string) => void
  onContextMenu?: ContextMenuTrigger
}

function TreeNodeItem({ node, depth, selectedPath, onSelect, searchQuery, isExpanded, onToggle, onContextMenu }: TreeNodeProps) {
  const matchesSearch = searchQuery
    ? node.name.toLowerCase().includes(searchQuery.toLowerCase())
    : false

  // Long-press handler for mobile context menu
  const handleLongPress = useCallback((e: React.TouchEvent) => {
    if (!onContextMenu) return
    e.preventDefault()
    const touch = e.touches[0] ?? e.changedTouches[0]
    if (touch) {
      onContextMenu(node.path, node.type, touch.clientX, touch.clientY)
    }
  }, [onContextMenu, node.path, node.type])

  const { didFire: longPressFired, ...longPressHandlers } = useLongPress(handleLongPress)

  // Right-click handler for desktop
  const handleRightClick = useCallback((e: React.MouseEvent) => {
    if (!onContextMenu) return
    e.preventDefault()
    e.stopPropagation()
    onContextMenu(node.path, node.type, e.clientX, e.clientY)
  }, [onContextMenu, node.path, node.type])

  // Overflow button handler
  const handleOverflow = useCallback((e: React.MouseEvent) => {
    if (!onContextMenu) return
    e.stopPropagation()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    onContextMenu(node.path, node.type, rect.right, rect.bottom)
  }, [onContextMenu, node.path, node.type])

  if (node.type === 'file') {
    const isSelected = selectedPath === node.path
    return (
      <div
        className={cn(
          'flex items-center gap-1 w-full rounded-md transition-colors text-[11px] group min-h-[32px]',
          isSelected
            ? 'bg-accent-cyan/15 text-accent-cyan'
            : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
          matchesSearch && !isSelected && 'bg-accent-green/5 text-accent-green',
        )}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        onContextMenu={handleRightClick}
        {...longPressHandlers}
      >
        <button
          onClick={(e) => {
            if (longPressFired()) { e.preventDefault(); return }
            onSelect(node.path, 'file')
          }}
          className="flex items-center gap-1.5 flex-1 min-w-0 py-1.5 px-1.5 text-left"
        >
          {getFileIcon(node.name)}
          <span className="truncate flex-1">{node.name}</span>
          {node.size !== undefined && (
            <span className="text-[9px] text-text-tertiary/50 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
              {formatSize(node.size)}
            </span>
          )}
        </button>
        {/* Overflow action button — always accessible */}
        <button
          onClick={handleOverflow}
          className="p-1 rounded text-text-tertiary/30 opacity-0 group-hover:opacity-100 hover:text-text-primary hover:bg-bg-hover transition-all shrink-0 mr-1 min-h-[24px] min-w-[24px] flex items-center justify-center sm:opacity-0 touch:opacity-60"
          title="Actions"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>
    )
  }

  // Directory
  const expanded = isExpanded(node.path)
  const hasChildren = (node.children?.length ?? 0) > 0
  return (
    <div>
      <div
        className={cn(
          'flex items-center gap-0.5 w-full rounded-md transition-colors text-[11px] text-text-primary hover:bg-bg-tertiary min-h-[32px] group',
          selectedPath === node.path && 'bg-accent-cyan/10',
          matchesSearch && 'bg-accent-green/5',
        )}
        style={{ paddingLeft: `${depth * 14 + 2}px` }}
        onContextMenu={handleRightClick}
        {...longPressHandlers}
      >
        <button
          onClick={(e) => {
            if (longPressFired()) { e.preventDefault(); return }
            onToggle(node.path)
            onSelect(node.path, 'dir')
          }}
          className="flex items-center gap-1 flex-1 min-w-0 py-1.5 px-1.5 text-left"
        >
          {hasChildren ? (
            expanded
              ? <ChevronDown className="w-3 h-3 text-text-tertiary shrink-0" />
              : <ChevronRight className="w-3 h-3 text-text-tertiary shrink-0" />
          ) : <span className="w-3" />}
          {expanded
            ? <FolderOpen className="w-3.5 h-3.5 text-accent-yellow/80 shrink-0" />
            : <Folder className="w-3.5 h-3.5 text-accent-yellow/60 shrink-0" />}
          <span className="truncate font-medium">{node.name}</span>
          {hasChildren && (
            <span className="text-[9px] text-text-tertiary/40 ml-auto shrink-0">{node.children!.length}</span>
          )}
        </button>
        {/* Overflow action button */}
        <button
          onClick={handleOverflow}
          className="p-1 rounded text-text-tertiary/30 opacity-0 group-hover:opacity-100 hover:text-text-primary hover:bg-bg-hover transition-all shrink-0 mr-1 min-h-[24px] min-w-[24px] flex items-center justify-center sm:opacity-0 touch:opacity-60"
          title="Actions"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>
      {expanded && node.children?.map(child => (
        <TreeNodeItem
          key={child.path}
          node={child}
          depth={depth + 1}
          selectedPath={selectedPath}
          onSelect={onSelect}
          searchQuery={searchQuery}
          isExpanded={isExpanded}
          onToggle={onToggle}
          onContextMenu={onContextMenu}
        />
      ))}
    </div>
  )
}

// ─── WorkspaceTree ────────────────────────────────────────────────────

interface WorkspaceTreeProps {
  tree: WorkspaceTreeNode | null
  isLoading: boolean
  selectedPath: string | null
  onSelect: (path: string, type: 'file' | 'dir') => void
  searchQuery?: string
  onContextMenu?: ContextMenuTrigger
}

export function WorkspaceTree({ tree, isLoading, selectedPath, onSelect, searchQuery, onContextMenu }: WorkspaceTreeProps) {
  const { isExpanded, toggle } = useExpandedFolders('workspace-tree-expanded', selectedPath)

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-32 text-text-tertiary text-xs animate-pulse">
        Loading workspace...
      </div>
    )
  }

  if (!tree) {
    return (
      <div className="flex items-center justify-center h-32 text-text-tertiary text-xs">
        Workspace not found
      </div>
    )
  }

  return (
    <div className="p-1.5">
      {tree.children?.map(child => (
        <TreeNodeItem
          key={child.path}
          node={child}
          depth={0}
          selectedPath={selectedPath}
          onSelect={onSelect}
          searchQuery={searchQuery}
          isExpanded={isExpanded}
          onToggle={toggle}
          onContextMenu={onContextMenu}
        />
      ))}
      {(!tree.children || tree.children.length === 0) && (
        <div className="flex items-center justify-center h-20 text-text-tertiary text-xs">
          Empty directory
        </div>
      )}
    </div>
  )
}

export { getFileIcon, formatSize }
