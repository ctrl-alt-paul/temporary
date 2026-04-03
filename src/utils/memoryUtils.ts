/**
 * @module memoryUtils
 * Pure helper functions for the Memory page — date formatting,
 * staleness classification, and URI path extraction.
 */

/** Convert an ISO date string to a human-readable relative time label. */
export function relativeDate(iso: string | null): string {
  if (!iso) return 'unknown'
  const d = new Date(iso)
  const now = new Date()
  const diffMs = now.getTime() - d.getTime()
  const diffDays = Math.floor(diffMs / 86400000)
  if (diffDays === 0) return 'today'
  if (diffDays === 1) return 'yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`
  return `${Math.floor(diffDays / 30)}mo ago`
}

/** Categorise a file's modification time into a freshness bucket. */
export function staleness(mtime: string | null): 'fresh' | 'aging' | 'stale' {
  if (!mtime) return 'stale'
  const diffDays = (Date.now() - new Date(mtime).getTime()) / 86400000
  if (diffDays < 7) return 'fresh'
  if (diffDays < 21) return 'aging'
  return 'stale'
}

/** Strip the `qmd://workspace/` prefix from a memory URI to get a relative path. */
export function uriToRelPath(uri: string): string {
  return uri.replace(/^qmd:\/\/workspace\//, '')
}
