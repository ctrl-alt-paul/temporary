/**
 * usePipelineRunner — SSE consumer for backend-driven pipeline execution.
 * All task/pipeline execution runs server-side (taskRunnerService).
 * This hook subscribes to SSE events for real-time UI updates and
 * provides API call wrappers for start/cancel.
 */
import { useState, useRef, useCallback, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
async function fetchJson(path: string, opts?: RequestInit) {
  const res = await fetch(path, opts)
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }))
    throw new Error(body.error || `HTTP ${res.status}`)
  }
  return res.json()
}

interface PipelineState {
  isRunning: boolean
  currentTaskId: string | null
  currentTaskTitle: string | null
  currentStage: string | null
  tasksCompleted: number
  stagesCompleted: number
  error: string | null
  log: { time: string; message: string }[]
  taskSessionKeys: Record<string, string>
}

const API_BASE = '/api'

function formatTime(): string {
  return new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function usePipelineRunner(projectId: string) {
  const queryClient = useQueryClient()
  const eventSourceRef = useRef<EventSource | null>(null)

  const [state, setState] = useState<PipelineState>({
    isRunning: false, currentTaskId: null, currentTaskTitle: null,
    currentStage: null, tasksCompleted: 0, stagesCompleted: 0,
    error: null, log: [], taskSessionKeys: {},
  })

  const addLog = useCallback((message: string) => {
    setState(prev => ({
      ...prev,
      log: [...prev.log, { time: formatTime(), message }],
    }))
  }, [])

  // ─── Hydrate state from backend on mount ────────────────────────────

  useEffect(() => {
    const hydrate = async () => {
      try {
        const status = await fetchJson(`${API_BASE}/projects/${projectId}/pipeline/status`)
        if (!status || status.status === 'none') return

        // Restore state from backend
        setState(prev => ({
          ...prev,
          isRunning: status.status === 'running',
          currentTaskId: status.current_task_id || null,
          currentStage: status.current_stage || null,
          tasksCompleted: status.tasks_completed || 0,
          stagesCompleted: status.stages_completed || 0,
          error: status.error || null,
          log: status.log || prev.log,
          taskSessionKeys: status.taskSessionKeys || {},
        }))

        // If running, connect to SSE
        if (status.status === 'running') {
          connectSse()
        }
      } catch {
        // Status endpoint failed — not critical
      }
    }
    hydrate()

    return () => {
      eventSourceRef.current?.close()
      eventSourceRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // ─── SSE Connection ─────────────────────────────────────────────────

  const connectSse = useCallback(() => {
    // Close existing connection
    eventSourceRef.current?.close()

    const es = new EventSource(`${API_BASE}/pipeline/events?projectId=${projectId}`)
    eventSourceRef.current = es

    es.addEventListener('pipeline_started', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({ ...prev, isRunning: true, error: null, currentStage: data.fromStage }))
      addLog(`🚀 Pipeline started from ${data.fromStage} stage`)
    })

    es.addEventListener('task_started', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({
        ...prev,
        currentTaskId: data.taskId,
        currentTaskTitle: data.title,
        currentStage: data.stage,
        taskSessionKeys: data.sessionKey
          ? { ...prev.taskSessionKeys, [data.taskId]: data.sessionKey }
          : prev.taskSessionKeys,
      }))
      addLog(`▶ Running: ${data.title} (${data.stage})`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('task_progress', (e) => {
      const data = JSON.parse(e.data)
      if (data.message) addLog(`📋 ${data.message}`)
    })

    es.addEventListener('task_stall_nudge', (e) => {
      const data = JSON.parse(e.data)
      addLog(`⚠️ Task stalled — nudging (${data.nudgeCount}/${data.maxNudges})`)
    })

    es.addEventListener('task_validating', (e) => {
      const data = JSON.parse(e.data)
      addLog(`🔍 Validating (attempt ${data.attempt})...`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('task_validated', (e) => {
      const data = JSON.parse(e.data)
      addLog(`✅ Validation passed${data.commitHash ? ` (${data.commitHash.slice(0, 7)})` : ''} — attempt ${data.attempt}`)
    })

    es.addEventListener('task_validation_failed', (e) => {
      const data = JSON.parse(e.data)
      addLog(`⚠️ Validation failed (${data.attempt}/${data.maxAttempts})${data.feedback ? ': ' + data.feedback : ''}`)
    })

    es.addEventListener('task_complete', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({
        ...prev,
        tasksCompleted: prev.tasksCompleted + 1,
        currentTaskId: null,
        currentTaskTitle: null,
      }))
      const cost = data.costUsd ? ` ($${data.costUsd.toFixed(4)})` : ''
      addLog(`✅ Task complete${cost}`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
    })

    es.addEventListener('task_failed', (e) => {
      const data = JSON.parse(e.data)
      addLog(`❌ Task failed: ${data.error}`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('task_blocked', (e) => {
      const data = JSON.parse(e.data)
      addLog(`🚫 Task blocked: ${data.reason}`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('task_cancelled', () => {
      addLog('⏹ Task cancelled')
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('stage_skipped', (e) => {
      const data = JSON.parse(e.data)
      addLog(`⏭ ${data.stage} — ${data.reason}`)
    })

    es.addEventListener('stage_advanced', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({
        ...prev,
        stagesCompleted: prev.stagesCompleted + 1,
        currentStage: data.to,
      }))
      addLog(`➡️ Advanced: ${data.from} → ${data.to}`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('pipeline_paused', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({ ...prev, isRunning: false }))
      addLog(`⏸ Pipeline paused at ${data.stage} — ${data.reason}`)
      es.close()
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('pipeline_complete', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({
        ...prev, isRunning: false, currentTaskId: null, currentTaskTitle: null,
      }))
      const cost = data.totalCost ? ` · $${data.totalCost.toFixed(4)}` : ''
      addLog(`🏁 Pipeline complete — ${data.tasksCompleted} tasks · ${data.elapsed}s${cost}`)
      es.close()
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('pipeline_error', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({
        ...prev, isRunning: false, error: data.error,
        currentTaskId: null, currentTaskTitle: null,
      }))
      addLog(`❌ Pipeline error: ${data.error}`)
      es.close()
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('pipeline_cancelled', () => {
      setState(prev => ({
        ...prev, isRunning: false, currentTaskId: null, currentTaskTitle: null,
      }))
      addLog('⏹ Pipeline cancelled')
      es.close()
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.onerror = () => {
      // SSE reconnects automatically — no action needed unless we want to log
    }
  }, [projectId, queryClient, addLog])

  // ─── Start pipeline ───────────────────────────────────────────────────

  const start = useCallback(async (_tasks: unknown, currentStage: string) => {
    setState({
      isRunning: true, currentTaskId: null, currentTaskTitle: null,
      currentStage, tasksCompleted: 0, stagesCompleted: 0,
      error: null,
      log: [{ time: formatTime(), message: `🚀 Starting pipeline from ${currentStage} stage...` }],
      taskSessionKeys: {},
    })

    connectSse()

    try {
      await fetchJson(`${API_BASE}/projects/${projectId}/pipeline/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromStage: currentStage }),
      })
    } catch (err) {
      setState(prev => ({
        ...prev, isRunning: false, error: (err as Error).message,
      }))
      addLog(`❌ Failed to start pipeline: ${(err as Error).message}`)
      eventSourceRef.current?.close()
    }
  }, [projectId, connectSse, addLog])

  // ─── Cancel pipeline ──────────────────────────────────────────────────

  const cancel = useCallback(async () => {
    addLog('⏹ Cancelling...')
    try {
      await fetchJson(`${API_BASE}/projects/${projectId}/pipeline/cancel`, {
        method: 'POST',
      })
    } catch (err) {
      addLog(`⚠️ Cancel failed: ${(err as Error).message}`)
    }
  }, [projectId, addLog])

  // ─── Clear log ────────────────────────────────────────────────────────

  const clearLog = useCallback(() => {
    setState({
      isRunning: false, currentTaskId: null, currentTaskTitle: null,
      currentStage: null, tasksCompleted: 0, stagesCompleted: 0,
      error: null, log: [], taskSessionKeys: {},
    })
  }, [])

  return { ...state, start, cancel, clearLog }
}
