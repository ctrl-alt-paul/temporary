/**
 * Workspace Browser types — shared interfaces for the ~/.openclaw workspace browser.
 * @module types/workspace
 */

// ─── Tree ─────────────────────────────────────────────────────────────

export interface WorkspaceTreeNode {
  name: string
  type: 'dir' | 'file'
  path: string
  size?: number
  binary?: boolean
  children?: WorkspaceTreeNode[]
}

// ─── File Content ─────────────────────────────────────────────────────

export interface WorkspaceFileContent {
  content: string | null
  binary: boolean
  size: number
  truncated?: boolean
  /** Last modified time as Unix epoch milliseconds. */
  mtime?: number
}

// ─── Search ───────────────────────────────────────────────────────────

export interface WorkspaceSearchResult {
  name: string
  type: 'dir' | 'file'
  path: string
  size?: number
}

// ─── Clipboard ────────────────────────────────────────────────────────

/** Internal clipboard state for copy/cut operations. */
export interface WorkspaceClipboardState {
  /** The operation type: copy keeps the source, cut removes it on paste. */
  operation: 'copy' | 'cut'
  /** Source relative path. */
  path: string
  /** Source item type. */
  type: 'file' | 'dir'
  /** Display name of the item. */
  name: string
}

/** Conflict check result from backend. */
export interface WorkspaceConflictResult {
  exists: boolean
  type?: 'file' | 'dir'
}
