import { useState, useEffect, useCallback } from 'react'
import type { CreditsData } from '@/types/credits'

const POLL_INTERVAL_MS = 120_000

/**
 * Lightweight credits poller for the status bar.
 * Independent of React Query so it works on every page without the Credits page mounted.
 */
export function useCreditsStatus() {
  const [data, setData] = useState<CreditsData | null>(null)

  const fetchCredits = useCallback(async () => {
    try {
      const resp = await fetch('/api/costs/credits')
      if (resp.ok) {
        const json: CreditsData = await resp.json()
        setData(json)
      }
    } catch {
      // Silently ignore — status bar degrades gracefully
    }
  }, [])

  useEffect(() => {
    fetchCredits()
    const interval = setInterval(fetchCredits, POLL_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [fetchCredits])

  return data
}
