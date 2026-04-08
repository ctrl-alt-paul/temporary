/**
 * Hook for fetching extended git details for the Git Operations Dialog.
 * Only fetches when the dialog is open; supports manual refresh.
 * @module features/status-bar/useGitDetails
 */
import { useState, useCallback } from 'react'
import type { GitDetails, GitActionName, GitActionResult } from '@/types/devops'
import { getGitDetails, executeGitAction } from '@/services/GitDetailsService'

interface UseGitDetailsReturn {
  details: GitDetails | null
  loading: boolean
  error: string | null
  actionLog: GitActionResult[]
  refresh: () => Promise<void>
  runAction: (action: GitActionName, opts?: { targetBranch?: string }) => Promise<void>
  clearLog: () => void
}

export function useGitDetails(): UseGitDetailsReturn {
  const [details, setDetails] = useState<GitDetails | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionLog, setActionLog] = useState<GitActionResult[]>([])

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getGitDetails()
      setDetails(data)
    } catch (err: any) {
      setError(err.message || 'Failed to load git details')
    } finally {
      setLoading(false)
    }
  }, [])

  const runAction = useCallback(async (action: GitActionName, opts?: { targetBranch?: string }) => {
    try {
      const result = await executeGitAction(action, opts)
      setActionLog(prev => [result, ...prev])
      // Auto-refresh details after mutating actions
      if (action !== 'open_pr') {
        const data = await getGitDetails()
        setDetails(data)
      }
    } catch (err: any) {
      setActionLog(prev => [{
        ok: false,
        action,
        output: '',
        error: err.message || 'Action failed',
      }, ...prev])
    }
  }, [])

  const clearLog = useCallback(() => setActionLog([]), [])

  return { details, loading, error, actionLog, refresh, runAction, clearLog }
}
