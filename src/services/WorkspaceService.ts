/**
 * Workspace Browser frontend service — API client for browsing, reading,
 * searching, editing, creating, renaming, and deleting files in ~/.openclaw.
 * @module services/WorkspaceService
 */
import { fetchJson } from './apiClient'
import type { WorkspaceTreeNode, WorkspaceFileContent, WorkspaceSearchResult, WorkspaceConflictResult } from '@/types/workspace'

// ─── Read-only ────────────────────────────────────────────────────────

/** Fetch the workspace file tree, optionally scoped to a sub-path. */
export async function getWorkspaceTree(relativePath = ''): Promise<WorkspaceTreeNode | null> {
  const params = relativePath ? `?path=${encodeURIComponent(relativePath)}` : ''
  const data = await fetchJson<{ tree: WorkspaceTreeNode }>(`/workspace/tree${params}`)
  return data.tree ?? null
}

/** Fetch the content of a workspace file. */
export async function getWorkspaceFileContent(relativePath: string): Promise<WorkspaceFileContent | null> {
  const data = await fetchJson<WorkspaceFileContent>(`/workspace/file?path=${encodeURIComponent(relativePath)}`)
  return data ?? null
}

/** Search files and folders by name within the workspace. */
export async function searchWorkspace(query: string): Promise<WorkspaceSearchResult[]> {
  const data = await fetchJson<{ results: WorkspaceSearchResult[] }>(`/workspace/search?q=${encodeURIComponent(query)}`)
  return data.results ?? []
}

// ─── Mutating ─────────────────────────────────────────────────────────

/** Write or create a text file. */
export async function writeWorkspaceFile(relativePath: string, content: string): Promise<{ ok: boolean; size?: number; error?: string }> {
  return fetchJson('/workspace/file', {
    method: 'PUT',
    body: JSON.stringify({ path: relativePath, content }),
  })
}

/** Create a new folder. */
export async function createWorkspaceFolder(relativePath: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson('/workspace/folder', {
    method: 'POST',
    body: JSON.stringify({ path: relativePath }),
  })
}

/** Rename a file or folder. */
export async function renameWorkspaceItem(oldPath: string, newPath: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson('/workspace/rename', {
    method: 'POST',
    body: JSON.stringify({ oldPath, newPath }),
  })
}

/** Delete a file or folder (requires confirm: true). */
export async function deleteWorkspaceItem(relativePath: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson('/workspace/delete', {
    method: 'POST',
    body: JSON.stringify({ path: relativePath, confirm: true }),
  })
}

// ─── Clipboard ───────────────────────────────────────────────────────

/** Check whether a destination path already exists (conflict detection). */
export async function checkWorkspaceConflict(destPath: string): Promise<WorkspaceConflictResult> {
  return fetchJson(`/workspace/conflict?path=${encodeURIComponent(destPath)}`)
}

/** Copy a file or folder within the workspace. */
export async function copyWorkspaceItem(src: string, dest: string, overwrite = false): Promise<{ ok: boolean; error?: string }> {
  return fetchJson('/workspace/copy', {
    method: 'POST',
    body: JSON.stringify({ src, dest, overwrite }),
  })
}

/** Move (cut + paste) a file or folder within the workspace. */
export async function moveWorkspaceItem(src: string, dest: string, overwrite = false): Promise<{ ok: boolean; error?: string }> {
  return fetchJson('/workspace/move', {
    method: 'POST',
    body: JSON.stringify({ src, dest, overwrite }),
  })
}

/** Duplicate a file or folder (auto-named copy in same directory). */
export async function duplicateWorkspaceItem(relativePath: string): Promise<{ ok: boolean; newPath?: string; error?: string }> {
  return fetchJson('/workspace/duplicate', {
    method: 'POST',
    body: JSON.stringify({ path: relativePath }),
  })
}
