/**
 * Hook managing Dex HQ session state — active session selection, global
 * session ensure, project filtering, and session list polling.
 */
import { useState, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as dexHq from '@/services/DexHqService'

export function useDexSessions() {
  const queryClient = useQueryClient()
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)

  const { data } = useQuery({
    queryKey: ['dex-sessions'],
    queryFn: () => dexHq.listSessions(),
    refetchInterval: 10_000,
  })

  const sessions = data?.sessions ?? []
  const activeSession = sessions.find(s => s.id === activeSessionId) ?? null

  /** Ensure the global session exists and select it if nothing is selected. */
  const ensureGlobal = useCallback(async () => {
    const { session } = await dexHq.ensureGlobalSession()
    queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
    if (!activeSessionId) setActiveSessionId(session.id)
  }, [activeSessionId, queryClient])

  /** Select a project — also auto-select or create its session. */
  const selectProject = useCallback(async (projectId: string | null) => {
    setSelectedProjectId(projectId)
    if (!projectId) return
    const { session } = await dexHq.ensureProjectSession(projectId)
    queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
    setActiveSessionId(session.id)
  }, [queryClient])

  return {
    sessions,
    activeSession,
    activeSessionId,
    setActiveSessionId,
    selectedProjectId,
    setSelectedProjectId: selectProject,
    ensureGlobal,
  }
}
