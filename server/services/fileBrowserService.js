/**
 * @module server/services/fileBrowserService
 * File browser operations — project path resolution, file tree, file content.
 * Extracted from projectService.js (R31).
 */
import { getDb } from '../db/sqlite.js'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve as resolvePath, extname, relative } from 'node:path'
import { homedir } from 'node:os'

// ─── Constants ─────────────────────────────────────────────────────────

export const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot',
  '.zip', '.tar', '.gz', '.br',
  '.mp3', '.mp4', '.wav', '.ogg',
  '.pdf', '.exe', '.dll', '.so', '.dylib',
  '.db', '.sqlite', '.sqlite3',
])

export const SKIP_DIRS = new Set(['.git', 'node_modules', '.next', '.vite', 'dist', '.cache', '__pycache__', '.turbo'])

// ─── Path Resolution ───────────────────────────────────────────────────

/**
 * Resolve a project path (expand ~) to an absolute path.
 */
export function resolveProjectPath(p) {
  if (!p) return null
  return p.replace(/^~/, homedir())
}

// ─── File Tree ─────────────────────────────────────────────────────────

/**
 * Build a hierarchical file tree for a project directory.
 * Returns { name, type: 'dir'|'file', children?, path (relative) }
 */
export function getProjectFileTree(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return null

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return null

  function walk(dir, depth = 0) {
    if (depth > 8) return [] // safety limit
    const entries = []
    let items
    try { items = readdirSync(dir, { withFileTypes: true }) } catch { return [] }

    // Sort: dirs first, then files, alphabetical within each group
    items.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1
      if (!a.isDirectory() && b.isDirectory()) return 1
      return a.name.localeCompare(b.name)
    })

    for (const item of items) {
      if (item.name.startsWith('.') && SKIP_DIRS.has(item.name)) continue
      if (SKIP_DIRS.has(item.name)) continue

      const fullPath = join(dir, item.name)
      const relPath = relative(root, fullPath)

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

  return { name: project.path.split('/').pop(), type: 'dir', path: '', children: walk(root) }
}

// ─── File Content ──────────────────────────────────────────────────────

/**
 * Read a file's content from a project directory.
 * Returns { content, size, binary } or null.
 */
export function getProjectFileContent(projectId, filePath) {
  const db = getDb()
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return null

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return null

  // Security: resolve and ensure path is within project directory
  const abs = resolvePath(root, filePath)
  if (!abs.startsWith(root)) return null // path traversal attempt

  if (!existsSync(abs)) return null

  const ext = extname(filePath).toLowerCase()
  if (BINARY_EXTENSIONS.has(ext)) {
    return { content: null, binary: true, size: statSync(abs).size }
  }

  const size = statSync(abs).size
  if (size > 2 * 1024 * 1024) {
    return { content: '// File too large to display (> 2MB)', binary: false, size, truncated: true }
  }

  try {
    const content = readFileSync(abs, 'utf8')
    return { content, binary: false, size }
  } catch {
    return null
  }
}

// ─── Docs Folder Listing ───────────────────────────────────────────────

const DOCS_FOLDER_ALLOWLIST = new Set(['reports', 'qa', 'smoke-reports'])

/**
 * List markdown reports under a project's docs/<folder>/ directory.
 * Folder is allowlist-checked to prevent path injection via the parameter.
 * Returns [] when the folder doesn't exist; null when project/folder invalid.
 *
 * @param {string} projectId
 * @param {string} folder  one of 'reports' | 'qa' | 'smoke-reports'
 * @returns {Array<{name: string, path: string, mtime: string, size: number}> | null}
 */
export function listProjectDocsFolder(projectId, folder) {
  if (!DOCS_FOLDER_ALLOWLIST.has(folder)) return null

  const db = getDb()
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return null

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return null

  const docsDir = resolvePath(root, 'docs', folder)
  // Defensive: allowlist already prevents injection, but double-check.
  if (!docsDir.startsWith(root)) return null
  if (!existsSync(docsDir)) return []

  let items
  try { items = readdirSync(docsDir, { withFileTypes: true }) } catch { return [] }

  const files = []
  for (const item of items) {
    if (!item.isFile()) continue
    if (!item.name.toLowerCase().endsWith('.md')) continue
    const abs = join(docsDir, item.name)
    let stat
    try { stat = statSync(abs) } catch { continue }
    files.push({
      name: item.name,
      path: `docs/${folder}/${item.name}`,
      mtime: stat.mtime.toISOString(),
      size: stat.size,
    })
  }

  if (folder === 'qa') {
    files.sort((a, b) => parseRoundNumber(b.name) - parseRoundNumber(a.name))
  } else {
    files.sort((a, b) => (a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : 0))
  }
  return files
}

function parseRoundNumber(name) {
  const m = name.match(/^round-(\d+)\.md$/i)
  return m ? parseInt(m[1], 10) : 0
}
