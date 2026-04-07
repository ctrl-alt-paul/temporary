/**
 * useExpandedFolders — session-persisted folder expand/collapse state.
 *
 * Folders start collapsed. The hook auto-expands the parent chain when
 * a selected path requires revealing ancestors (e.g. direct navigation).
 *
 * State is stored in sessionStorage so it survives page refreshes within
 * the same browser tab but resets when the tab is closed.
 *
 * @module hooks/useExpandedFolders
 */
import { useState, useCallback, useEffect, useRef } from 'react'

/** Return all ancestor directory paths for a given path (not including the path itself). */
function getAncestors(path: string): string[] {
  const parts = path.split('/')
  const ancestors: string[] = []
  for (let i = 1; i < parts.length; i++) {
    ancestors.push(parts.slice(0, i).join('/'))
  }
  return ancestors
}

function loadFromSession(key: string): Set<string> {
  try {
    const raw = sessionStorage.getItem(key)
    if (raw) return new Set(JSON.parse(raw))
  } catch { /* ignore corrupt data */ }
  return new Set()
}

function saveToSession(key: string, set: Set<string>) {
  try {
    sessionStorage.setItem(key, JSON.stringify([...set]))
  } catch { /* quota exceeded — silently drop */ }
}

export function useExpandedFolders(storageKey: string, selectedPath: string | null) {
  const [expanded, setExpanded] = useState<Set<string>>(() => loadFromSession(storageKey))
  const prevSelectedPath = useRef<string | null>(null)

  // Persist to sessionStorage on every change.
  useEffect(() => {
    saveToSession(storageKey, expanded)
  }, [storageKey, expanded])

  // Auto-expand parent chain when selectedPath changes (e.g. direct navigation).
  useEffect(() => {
    if (selectedPath && selectedPath !== prevSelectedPath.current) {
      const ancestors = getAncestors(selectedPath)
      if (ancestors.length > 0) {
        setExpanded(prev => {
          const next = new Set(prev)
          let changed = false
          for (const a of ancestors) {
            if (!next.has(a)) { next.add(a); changed = true }
          }
          return changed ? next : prev
        })
      }
    }
    prevSelectedPath.current = selectedPath
  }, [selectedPath])

  const isExpanded = useCallback((path: string) => expanded.has(path), [expanded])

  const toggle = useCallback((path: string) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  return { isExpanded, toggle }
}
