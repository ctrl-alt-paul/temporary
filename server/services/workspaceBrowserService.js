/**
 * Workspace Browser service — browse, read, search, edit, create, rename, delete
 * files within the ~/.openclaw workspace root. All operations are hard-locked to
 * WORKSPACE_ROOT; path traversal is rejected.
 * @module server/services/workspaceBrowserService
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, statSync, mkdirSync, renameSync, rmSync, cpSync } from 'node:fs'
import { join, resolve as resolvePath, extname, relative, basename, dirname } from 'node:path'
import { homedir } from 'node:os'
import { BINARY_EXTENSIONS, SKIP_DIRS } from './fileBrowserService.js'

// ─── Constants ─────────────────────────────────────────────────────────

/** Absolute root for all workspace operations — never escape this. */
export const WORKSPACE_ROOT = join(homedir(), '.openclaw')

/** Maximum file size for reading/editing (2 MB). */
const MAX_FILE_SIZE = 2 * 1024 * 1024

/** Maximum depth for tree traversal. */
const MAX_DEPTH = 10

/** Display path shown to users instead of the real absolute path. */
export const WORKSPACE_DISPLAY_ROOT = '~/.openclaw'

// ─── Path Safety ──────────────────────────────────────────────────────

/**
 * Resolve a relative path against WORKSPACE_ROOT and verify it stays inside.
 * Returns the absolute path or null if the path escapes the root.
 * @param {string} relativePath
 * @returns {string | null}
 */
export function safeResolve(relativePath) {
  if (!relativePath && relativePath !== '') return null
  // Reject absolute paths and obvious traversal attempts early
  if (relativePath.startsWith('/') || relativePath.includes('\0')) return null

  const abs = resolvePath(WORKSPACE_ROOT, relativePath)
  // Must start with WORKSPACE_ROOT (with trailing separator or exact match)
  if (abs !== WORKSPACE_ROOT && !abs.startsWith(WORKSPACE_ROOT + '/')) return null
  return abs
}

// ─── File Tree ────────────────────────────────────────────────────────

/**
 * Build a hierarchical file tree for a directory within the workspace.
 * @param {string} [relativePath=''] — relative to WORKSPACE_ROOT
 * @returns {import('./fileBrowserService.js').FileTreeNode | null}
 */
export function getWorkspaceTree(relativePath = '') {
  const abs = safeResolve(relativePath)
  if (!abs || !existsSync(abs)) return null

  const stat = statSync(abs)
  if (!stat.isDirectory()) return null

  function walk(dir, depth = 0) {
    if (depth > MAX_DEPTH) return []
    let items
    try { items = readdirSync(dir, { withFileTypes: true }) } catch { return [] }

    items.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1
      if (!a.isDirectory() && b.isDirectory()) return 1
      return a.name.localeCompare(b.name)
    })

    const entries = []
    for (const item of items) {
      if (SKIP_DIRS.has(item.name)) continue
      if (item.name.startsWith('.') && item.name !== '.openclaw') continue

      const fullPath = join(dir, item.name)
      const relPath = relative(WORKSPACE_ROOT, fullPath)

      if (item.isDirectory()) {
        entries.push({
          name: item.name,
          type: 'dir',
          path: relPath,
          children: walk(fullPath, depth + 1),
        })
      } else {
        const ext = extname(item.name).toLowerCase()
        let size = 0
        try { size = statSync(fullPath).size } catch {}
        entries.push({
          name: item.name,
          type: 'file',
          path: relPath,
          size,
          binary: BINARY_EXTENSIONS.has(ext),
        })
      }
    }
    return entries
  }

  const dirName = relativePath ? basename(abs) : WORKSPACE_DISPLAY_ROOT
  return { name: dirName, type: 'dir', path: relativePath, children: walk(abs) }
}

// ─── File Content ─────────────────────────────────────────────────────

/**
 * Read a file's content from the workspace.
 * @param {string} relativePath
 * @returns {{ content: string | null, binary: boolean, size: number, truncated?: boolean } | null}
 */
export function getWorkspaceFileContent(relativePath) {
  const abs = safeResolve(relativePath)
  if (!abs || !existsSync(abs)) return null

  const stat = statSync(abs)
  if (stat.isDirectory()) return null

  const ext = extname(relativePath).toLowerCase()
  const mtime = stat.mtimeMs

  if (BINARY_EXTENSIONS.has(ext)) {
    return { content: null, binary: true, size: stat.size, mtime }
  }

  if (stat.size > MAX_FILE_SIZE) {
    return { content: '// File too large to display (> 2MB)', binary: false, size: stat.size, truncated: true, mtime }
  }

  try {
    const content = readFileSync(abs, 'utf8')
    return { content, binary: false, size: stat.size, mtime }
  } catch {
    return null
  }
}

// ─── Search ───────────────────────────────────────────────────────────

/**
 * Search files and folders within the workspace by name substring (case-insensitive).
 * Returns flat array of matching items (max 100 results).
 * @param {string} query
 * @returns {Array<{ name: string, type: 'dir' | 'file', path: string, size?: number }>}
 */
export function searchWorkspace(query) {
  if (!query || query.length < 2) return []
  const lowerQuery = query.toLowerCase()
  const results = []
  const MAX_RESULTS = 100

  function walk(dir, depth = 0) {
    if (depth > MAX_DEPTH || results.length >= MAX_RESULTS) return
    let items
    try { items = readdirSync(dir, { withFileTypes: true }) } catch { return }

    for (const item of items) {
      if (results.length >= MAX_RESULTS) return
      if (SKIP_DIRS.has(item.name)) continue
      if (item.name.startsWith('.') && item.name !== '.openclaw') continue

      const fullPath = join(dir, item.name)
      const relPath = relative(WORKSPACE_ROOT, fullPath)

      if (item.name.toLowerCase().includes(lowerQuery)) {
        const entry = { name: item.name, type: item.isDirectory() ? 'dir' : 'file', path: relPath }
        if (!item.isDirectory()) {
          try { entry.size = statSync(fullPath).size } catch {}
        }
        results.push(entry)
      }

      if (item.isDirectory()) {
        walk(fullPath, depth + 1)
      }
    }
  }

  walk(WORKSPACE_ROOT)
  return results
}

// ─── Mutating Operations ──────────────────────────────────────────────

/**
 * Write content to a file in the workspace (create or overwrite).
 * @param {string} relativePath
 * @param {string} content
 * @returns {{ ok: boolean, size: number } | { ok: false, error: string }}
 */
export function writeWorkspaceFile(relativePath, content) {
  const abs = safeResolve(relativePath)
  if (!abs) return { ok: false, error: 'Invalid path' }
  if (abs === WORKSPACE_ROOT) return { ok: false, error: 'Cannot write to root' }

  // Ensure parent directory exists
  const parent = dirname(abs)
  if (!existsSync(parent)) {
    try { mkdirSync(parent, { recursive: true }) } catch { return { ok: false, error: 'Cannot create parent directory' } }
  }

  try {
    writeFileSync(abs, content, 'utf8')
    return { ok: true, size: Buffer.byteLength(content, 'utf8') }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Create a new directory in the workspace.
 * @param {string} relativePath
 * @returns {{ ok: boolean } | { ok: false, error: string }}
 */
export function createWorkspaceFolder(relativePath) {
  const abs = safeResolve(relativePath)
  if (!abs) return { ok: false, error: 'Invalid path' }
  if (abs === WORKSPACE_ROOT) return { ok: false, error: 'Cannot create root' }

  if (existsSync(abs)) return { ok: false, error: 'Already exists' }

  try {
    mkdirSync(abs, { recursive: true })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Rename a file or directory in the workspace.
 * @param {string} oldRelativePath
 * @param {string} newRelativePath
 * @returns {{ ok: boolean } | { ok: false, error: string }}
 */
export function renameWorkspaceItem(oldRelativePath, newRelativePath) {
  const oldAbs = safeResolve(oldRelativePath)
  const newAbs = safeResolve(newRelativePath)
  if (!oldAbs || !newAbs) return { ok: false, error: 'Invalid path' }
  if (oldAbs === WORKSPACE_ROOT || newAbs === WORKSPACE_ROOT) return { ok: false, error: 'Cannot rename root' }

  if (!existsSync(oldAbs)) return { ok: false, error: 'Source not found' }
  if (existsSync(newAbs)) return { ok: false, error: 'Destination already exists' }

  // Ensure destination parent exists
  const parent = dirname(newAbs)
  if (!existsSync(parent)) {
    try { mkdirSync(parent, { recursive: true }) } catch { return { ok: false, error: 'Cannot create parent directory' } }
  }

  try {
    renameSync(oldAbs, newAbs)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Delete a file or directory in the workspace.
 * @param {string} relativePath
 * @returns {{ ok: boolean } | { ok: false, error: string }}
 */
export function deleteWorkspaceItem(relativePath) {
  const abs = safeResolve(relativePath)
  if (!abs) return { ok: false, error: 'Invalid path' }
  if (abs === WORKSPACE_ROOT) return { ok: false, error: 'Cannot delete workspace root' }

  if (!existsSync(abs)) return { ok: false, error: 'Not found' }

  try {
    rmSync(abs, { recursive: true, force: true })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

// ─── Clipboard Operations ────────────────────────────────────────────

/**
 * Check whether a destination path already exists (conflict detection).
 * @param {string} relativePath
 * @returns {{ exists: boolean, type?: 'file' | 'dir' }}
 */
export function checkConflict(relativePath) {
  const abs = safeResolve(relativePath)
  if (!abs) return { exists: false }
  if (!existsSync(abs)) return { exists: false }
  const stat = statSync(abs)
  return { exists: true, type: stat.isDirectory() ? 'dir' : 'file' }
}

/**
 * Copy a file or directory within the workspace.
 * @param {string} srcRelative — source relative path
 * @param {string} destRelative — destination relative path
 * @param {boolean} [overwrite=false] — replace existing destination
 * @returns {{ ok: boolean, error?: string }}
 */
export function copyWorkspaceItem(srcRelative, destRelative, overwrite = false) {
  const srcAbs = safeResolve(srcRelative)
  const destAbs = safeResolve(destRelative)
  if (!srcAbs || !destAbs) return { ok: false, error: 'Invalid path' }
  if (srcAbs === WORKSPACE_ROOT || destAbs === WORKSPACE_ROOT) return { ok: false, error: 'Cannot copy root' }
  if (!existsSync(srcAbs)) return { ok: false, error: 'Source not found' }

  // Prevent copying a directory into itself
  if (destAbs.startsWith(srcAbs + '/')) return { ok: false, error: 'Cannot copy a folder into itself' }

  if (existsSync(destAbs) && !overwrite) return { ok: false, error: 'Destination already exists' }

  const parent = dirname(destAbs)
  if (!existsSync(parent)) {
    try { mkdirSync(parent, { recursive: true }) } catch { return { ok: false, error: 'Cannot create parent directory' } }
  }

  try {
    cpSync(srcAbs, destAbs, { recursive: true, force: overwrite })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Move a file or directory within the workspace (cut + paste).
 * @param {string} srcRelative — source relative path
 * @param {string} destRelative — destination relative path
 * @param {boolean} [overwrite=false] — replace existing destination
 * @returns {{ ok: boolean, error?: string }}
 */
export function moveWorkspaceItem(srcRelative, destRelative, overwrite = false) {
  const srcAbs = safeResolve(srcRelative)
  const destAbs = safeResolve(destRelative)
  if (!srcAbs || !destAbs) return { ok: false, error: 'Invalid path' }
  if (srcAbs === WORKSPACE_ROOT || destAbs === WORKSPACE_ROOT) return { ok: false, error: 'Cannot move root' }
  if (!existsSync(srcAbs)) return { ok: false, error: 'Source not found' }

  // Prevent moving a directory into itself
  if (destAbs.startsWith(srcAbs + '/')) return { ok: false, error: 'Cannot move a folder into itself' }

  if (existsSync(destAbs)) {
    if (!overwrite) return { ok: false, error: 'Destination already exists' }
    try { rmSync(destAbs, { recursive: true, force: true }) } catch {}
  }

  const parent = dirname(destAbs)
  if (!existsSync(parent)) {
    try { mkdirSync(parent, { recursive: true }) } catch { return { ok: false, error: 'Cannot create parent directory' } }
  }

  try {
    renameSync(srcAbs, destAbs)
    return { ok: true }
  } catch {
    // Cross-device move: copy then delete
    try {
      cpSync(srcAbs, destAbs, { recursive: true })
      rmSync(srcAbs, { recursive: true, force: true })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }
}

/**
 * Duplicate a file or directory in the workspace (same parent, auto-suffixed name).
 * @param {string} relativePath
 * @returns {{ ok: boolean, newPath?: string, error?: string }}
 */
export function duplicateWorkspaceItem(relativePath) {
  const abs = safeResolve(relativePath)
  if (!abs) return { ok: false, error: 'Invalid path' }
  if (abs === WORKSPACE_ROOT) return { ok: false, error: 'Cannot duplicate root' }
  if (!existsSync(abs)) return { ok: false, error: 'Source not found' }

  const dir = dirname(abs)
  const name = basename(abs)
  const ext = extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name

  // Find a unique name: stem (copy), stem (copy 2), etc.
  let suffix = ' (copy)'
  let counter = 1
  let newName = `${stem}${suffix}${ext}`
  let newAbs = join(dir, newName)

  while (existsSync(newAbs)) {
    counter++
    suffix = ` (copy ${counter})`
    newName = `${stem}${suffix}${ext}`
    newAbs = join(dir, newName)
  }

  try {
    cpSync(abs, newAbs, { recursive: true })
    const newRelPath = relative(WORKSPACE_ROOT, newAbs)
    return { ok: true, newPath: newRelPath }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}
