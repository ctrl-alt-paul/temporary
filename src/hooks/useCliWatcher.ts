import { useState, useEffect, useCallback, useRef } from 'react'

export interface WatchSession {
  id: string
  filename: string
  startedAt: string
  isStructured: boolean
}

interface CliWatcherState {
  sessionId: string
  isStructured: boolean
}

/**
 * Extract the output filename from an exec command string.
 * Looks for redirects to /tmp/ps-cli-sessions/*.
 * e.g. "setsid claude ... > /tmp/ps-cli-sessions/abc.jsonl 2>&1 &" → "abc.jsonl"
 */
export function extractSessionFilename(command: string): string | null {
  // Match redirect (> or >>) to /tmp/ps-cli-sessions/filename
  const match = command.match(/>+\s*\/tmp\/ps-cli-sessions\/([^\s&;]+)/)
  if (match) return match[1]
  // Also match if the path appears as a bare argument (no redirect)
  const argMatch = command.match(/\/tmp\/ps-cli-sessions\/([^\s&;'"]+)/)
  return argMatch ? argMatch[1] : null
}

/**
 * Find a matching active session for a given exec command string.
 */
export function matchCommandToSession(
  command: string,
  activeSessions: WatchSession[],
): WatchSession | null {
  const filename = extractSessionFilename(command)
  if (!filename) return null
  return activeSessions.find(s => s.filename === filename) ?? null
}

/**
 * Hook that polls active CLI watch sessions and manages the viewer dialog state.
 * @param enabled - Whether to poll (e.g. only when chat is open)
 */
export function useCliWatcher(enabled = true) {
  const [activeSessions, setActiveSessions] = useState<WatchSession[]>([])
  const [watcher, setWatcher] = useState<CliWatcherState | null>(null)
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  // Poll active sessions every 4 seconds
  useEffect(() => {
    if (!enabled) return
    let cancelled = false

    const poll = async () => {
      try {
        const res = await fetch('/api/cli-watch')
        if (!res.ok) return
        const data: WatchSession[] = await res.json()
        if (!cancelled) setActiveSessions(data)
      } catch { /* ignore network errors */ }
    }

    poll()
    const interval = setInterval(() => {
      if (enabledRef.current) poll()
    }, 4000)

    return () => { cancelled = true; clearInterval(interval) }
  }, [enabled])

  const openWatcher = useCallback((sessionId: string, isStructured = true) => {
    setWatcher({ sessionId, isStructured })
  }, [])

  const closeWatcher = useCallback(() => {
    setWatcher(null)
  }, [])

  return { activeSessions, watcher, openWatcher, closeWatcher }
}
