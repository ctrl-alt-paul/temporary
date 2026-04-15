// Live-ticking elapsed-time hook. Emits a formatted duration string that updates
// every second while running=true. Returns frozen string when running=false.
// Used across calendar blocks, detail panels, project task cards, and pipeline header.

import { useEffect, useState } from 'react'
import { elapsedSeconds, formatDuration } from '@/utils/duration'

/**
 * Live-ticking elapsed string from an ISO start timestamp.
 * @param startedAt ISO start timestamp (or null — returns null)
 * @param running When true, ticks every second. When false, returns the frozen value.
 * @returns Formatted duration (e.g. "14m 22s") or null if no start time.
 */
export function useElapsedTime(startedAt: string | null | undefined, running: boolean): string | null {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!running || !startedAt) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running, startedAt])

  const seconds = elapsedSeconds(startedAt, now)
  return seconds == null ? null : formatDuration(seconds)
}
