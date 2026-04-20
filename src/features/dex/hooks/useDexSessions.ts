/**
 * Dex HQ session state hook — manages active session selection, global session
 * ensure, project filtering, and session list polling.
 *
 * Sessions are filtered by context:
 * - No project selected → show Global + ad-hoc sessions
 * - Project selected → show that project's sessions only
 *
 * @module features/dex/hooks/useDexSessions
 */
import { useState, useCallback, useMemo, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import * as dexHq from '@/services/DexHqService'
import type { DexSession } from '@/types/dex'

export function useDexSessions() {
  const queryClient = useQueryClient()
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()

  const { data } = useQuery({
    queryKey: ['dex-sessions'],
    queryFn: () => dexHq.listSessions(),
    refetchInterval: 10_000,
  })

  const allSessions = data?.sessions ?? []
  const activeSession = allSessions.find(s => s.id === activeSessionId) ?? null

  // Deep-link support (§10 §6.3 Ask-Dex): /dex?session=<id> preselects the
  // session once the list has loaded. Consumed-once: param is dropped after
  // apply so it doesn't "stick" across user-driven switches.
  useEffect(() => {
    const requested = searchParams.get('session')
    if (!requested) return
    if (!data) return
    const match = allSessions.find(s => s.id === requested)
    if (match) {
      setActiveSessionId(match.id)
      if (match.type === 'project' && match.project_id) {
        setSelectedProjectId(match.project_id)
      }
    }
    searchParams.delete('session')
    setSearchParams(searchParams, { replace: true })
  }, [data, searchParams, setSearchParams, allSessions])

  /** Sessions filtered by current project context. */
  const filteredSessions = useMemo((): DexSession[] => {
    if (selectedProjectId) {
      // Show only this project's sessions
      return allSessions.filter(s => s.type === 'project' && s.project_id === selectedProjectId)
    }
    // No project selected — show Global + ad-hoc
    return allSessions.filter(s => s.type === 'global' || s.type === 'adhoc')
  }, [allSessions, selectedProjectId])

  /** Ensure the global session exists and select it if nothing is selected. */
  const ensureGlobal = useCallback(async () => {
    try {
      const { session } = await dexHq.ensureGlobalSession()
      queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
      if (!activeSessionId) setActiveSessionId(session.id)
    } catch (err) {
      console.error('[useDexSessions] Failed to ensure global session:', err)
    }
  }, [activeSessionId, queryClient])

  /** Select a project — auto-select its most recent session (or create one). */
  const selectProject = useCallback(async (projectId: string | null) => {
    setSelectedProjectId(projectId)
    if (!projectId) {
      // Deselected project — switch to global session
      const globalSession = allSessions.find(s => s.type === 'global')
      if (globalSession) setActiveSessionId(globalSession.id)
      return
    }
    try {
      const { session } = await dexHq.ensureProjectSession(projectId)
      queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
      setActiveSessionId(session.id)
    } catch (err) {
      console.error('[useDexSessions] Failed to ensure project session:', err)
    }
  }, [queryClient, allSessions])

  /** Create a new session for the selected project. */
  const createNewProjectSession = useCallback(async () => {
    if (!selectedProjectId) return
    try {
      const { session } = await dexHq.createProjectSession(selectedProjectId)
      queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
      setActiveSessionId(session.id)
    } catch (err) {
      console.error('[useDexSessions] Failed to create project session:', err)
    }
  }, [selectedProjectId, queryClient])

  /** Create a new ad-hoc session (for global context). */
  const createNewAdhocSession = useCallback(async (title: string) => {
    try {
      const { session } = await dexHq.createSession({ type: 'adhoc', title })
      queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
      setActiveSessionId(session.id)
    } catch (err) {
      console.error('[useDexSessions] Failed to create adhoc session:', err)
    }
  }, [queryClient])

  return {
    /** All sessions (unfiltered). */
    allSessions,
    /** Sessions filtered by project context. */
    sessions: filteredSessions,
    activeSession,
    activeSessionId,
    setActiveSessionId,
    selectedProjectId,
    setSelectedProjectId: selectProject,
    ensureGlobal,
    createNewProjectSession,
    createNewAdhocSession,
  }
}
