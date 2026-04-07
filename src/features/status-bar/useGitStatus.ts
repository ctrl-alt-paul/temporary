/**
 * Hook that polls the PS repo's git status for the status-bar indicator.
 * @module features/status-bar/useGitStatus
 */
import { useState, useEffect, useCallback } from 'react'
import type { GitStatus } from '@/types/devops'

const POLL_MS = 60_000 // refresh every 60 s

export function useGitStatus(): GitStatus | null {
  const [data, setData] = useState<GitStatus | null>(null)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/devops/self/git-status')
      if (!res.ok) return
      setData(await res.json())
    } catch { /* swallow — status bar is best-effort */ }
  }, [])

  useEffect(() => {
    refresh()
    const id = setInterval(refresh, POLL_MS)
    return () => clearInterval(id)
  }, [refresh])

  return data
}
