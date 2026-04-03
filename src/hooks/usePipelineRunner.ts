/**
 * usePipelineRunner — SSE consumer for backend-driven pipeline AND manual task execution.
 * All task/pipeline execution runs server-side (taskRunnerService).
 * This hook subscribes to SSE events for real-time UI updates and
 * provides API call wrappers for start/cancel.
 *
 * SSE connects when:
 *   - A pipeline run has status 'running'
 *   - A manual task run is triggered (via connectForManualRun)
 *   - Any in_progress task is detected on hydration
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
  lastActivity: Record<string, { message: string; time: number }>
  resumeFromStage: string | null
}

const API_BASE = '/api'

function formatTime(): string {
  return new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function formatTimeFromIso(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch { return iso }
}

/**
 * Format a raw DB log entry (event object) into a human-readable message.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function formatRawLogEntry(entry: Record<string, any>): { time: string; message: string } | null {
  const time = formatTimeFromIso(entry.time)
  switch (entry.event) {
    case 'pipeline_started':
      return { time, message: `🚀 Pipeline started from ${entry.fromStage ?? '?'} stage` }
    case 'task_started':
      return { time, message: `▶ Running: ${entry.title ?? 'task'} (${entry.stage ?? '?'})` }
    case 'task_progress':
      return entry.message ? { time, message: `📋 ${entry.message}` } : null
    case 'task_stall_nudge':
      return { time, message: `⚠️ Task stalled — nudging (${entry.nudgeCount ?? '?'}/${entry.maxNudges ?? '?'})` }
    case 'task_validating':
      return { time, message: `🔍 Validating (attempt ${entry.attempt ?? '?'})...` }
    case 'task_validated':
      return { time, message: `✅ Validation passed${entry.commitHash ? ` (${String(entry.commitHash).slice(0, 7)})` : ''} — attempt ${entry.attempt ?? '?'}` }
    case 'task_validation_failed':
      return { time, message: `⚠️ Validation failed (${entry.attempt ?? '?'}/${entry.maxAttempts ?? '?'})${entry.feedback ? ': ' + String(entry.feedback).slice(0, 120) : ''}` }
    case 'task_complete': {
      const cost = entry.costUsd ? ` (${Number(entry.costUsd).toFixed(4)})` : ''
      return { time, message: `✅ Task complete${cost}` }
    }
    case 'task_failed':
      return { time, message: `❌ Task failed: ${entry.error ?? 'unknown'}` }
    case 'task_blocked':
      return { time, message: `🚫 Task blocked: ${entry.reason ?? ''}` }
    case 'task_cancelled':
      return { time, message: '⏹ Task cancelled' }
    case 'task_skipped':
      return { time, message: `⏭ Skipped: ${entry.title ?? 'task'} — ${entry.reason ?? ''}` }
    case 'stage_skipped':
      return { time, message: `⏭ ${entry.stage ?? ''} — ${entry.reason ?? 'skipped'}` }
    case 'stage_advanced':
      return { time, message: `➡️ Advanced: ${entry.from ?? '?'} → ${entry.to ?? '?'}` }
    case 'pipeline_paused':
      return { time, message: `⏸ Pipeline paused at ${entry.stage ?? '?'} — ${entry.reason ?? ''}` }
    case 'pipeline_complete': {
      const cost = entry.totalCost ? ` · ${Number(entry.totalCost).toFixed(4)}` : ''
      return { time, message: `🏁 Pipeline complete — ${entry.tasksCompleted ?? '?'} tasks${entry.elapsed ? ` · ${entry.elapsed}s` : ''}${cost}` }
    }
    case 'pipeline_error':
      return { time, message: `❌ Pipeline error: ${entry.error ?? ''}` }
    case 'pipeline_cancelled':
      return { time, message: '⏹ Pipeline cancelled' }
    case 'qa_bugs_found': {
      const rec = entry.recommendation === 'block' ? '🔴 Block' : '🟡 Fix Required'
      const autoMsg = entry.autoResume ? ' — auto-resuming build' : ' — paused for CEO review'
      return { time, message: `🐛 QA ${rec}: ${entry.bugCount ?? 0} bug(s) found (round ${entry.round ?? '?'})${autoMsg}` }
    }
    default:
      return entry.message ? { time, message: entry.message } : null
  }
}

export function usePipelineRunner(projectId: string) {
  const queryClient = useQueryClient()
  const eventSourceRef = useRef<EventSource | null>(null)
  const sseConnectedRef = useRef(false)

  const [state, setState] = useState<PipelineState>({
    isRunning: false, currentTaskId: null, currentTaskTitle: null,
    currentStage: null, tasksCompleted: 0, stagesCompleted: 0,
    error: null, log: [], taskSessionKeys: {}, lastActivity: {}, resumeFromStage: null,
  })

  const addLog = useCallback((message: string) => {
    setState(prev => ({
      ...prev,
      log: [...prev.log, { time: formatTime(), message }],
    }))
  }, [])

  // ─── SSE Connection ─────────────────────────────────────────────────

  // Returns a promise that resolves when SSE is open (or rejects after timeout)
  const connectSse = useCallback((): Promise<void> => {
    if (sseConnectedRef.current && eventSourceRef.current?.readyState !== EventSource.CLOSED) {
      return Promise.resolve()
    }
    eventSourceRef.current?.close()

    const es = new EventSource(`${API_BASE}/pipeline/events?projectId=${projectId}`)
    eventSourceRef.current = es
    sseConnectedRef.current = true

    // Resolve when connection opens so callers can wait for it
    const openPromise = new Promise<void>((resolve) => {
      const timeout = setTimeout(() => resolve(), 3000)
      es.addEventListener('open', () => { clearTimeout(timeout); resolve() }, { once: true })
    })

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
        lastActivity: data.taskId && data.message
          ? { ...prev.lastActivity, [data.taskId]: { message: data.message, time: Date.now() } }
          : prev.lastActivity,
      }))
      const engineMsg = data.engine && data.engine !== 'openclaw' ? ` [${data.engine}]` : ''
      addLog(`▶ Running: ${data.title} (${data.stage})${engineMsg}`)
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
      const engineMsg = data.engine && data.engine !== 'openclaw' ? ` [${data.engine}]` : ''
      addLog(`✅ Task complete${cost}${engineMsg}`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.refetchQueries({ queryKey: ['project-detail', projectId] })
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
      queryClient.refetchQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('task_cancelled', () => {
      addLog('⏹ Task cancelled')
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('stage_skipped', (e) => {
      const data = JSON.parse(e.data)
      addLog(`⏭ ${data.stage} — ${data.reason}`)
    })

    es.addEventListener('task_skipped', (e) => {
      const data = JSON.parse(e.data)
      addLog(`⏭ Skipped: ${data.title ?? 'task'} — ${data.reason ?? ''}`)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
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

    es.addEventListener('qa_bugs_found', (e) => {
      const data = JSON.parse(e.data)
      const rec = data.recommendation === 'block' ? '🔴 Block' : '🟡 Fix Required'
      const autoMsg = data.autoResume ? ' — auto-resuming build' : ' — paused for CEO review'
      addLog(`🐛 QA ${rec}: ${data.bugCount ?? 0} bug(s) found (round ${data.round ?? '?'})${autoMsg}`)
      if (data.resumeFromStage) {
        setState(prev => ({ ...prev, resumeFromStage: data.resumeFromStage }))
      }
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-runs', projectId] })
    })

    es.addEventListener('pipeline_paused', (e) => {
      const data = JSON.parse(e.data)
      setState(prev => ({ ...prev, isRunning: false, currentTaskId: null, currentTaskTitle: null }))
      addLog(`⏸ Pipeline paused at ${data.stage} — ${data.reason}`)
      es.close()
      sseConnectedRef.current = false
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
      sseConnectedRef.current = false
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
      sseConnectedRef.current = false
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.addEventListener('pipeline_cancelled', () => {
      setState(prev => ({
        ...prev, isRunning: false, currentTaskId: null, currentTaskTitle: null,
      }))
      addLog('⏹ Pipeline cancelled')
      es.close()
      sseConnectedRef.current = false
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    })

    es.onerror = () => {
      // SSE reconnects automatically — no action needed unless we want to log
    }

    return openPromise
  }, [projectId, queryClient, addLog])

  // ─── Hydrate state from backend on mount ────────────────────────────

  useEffect(() => {
    const hydrate = async () => {
      try {
        const status = await fetchJson(`${API_BASE}/projects/${projectId}/pipeline/status`)

        // Check for any in_progress/validating task (manual run or pipeline)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let activeTask: any = null
        try {
          const detail = await fetchJson(`${API_BASE}/pipeline/projects/${projectId}`)
          activeTask = detail?.tasks?.find((t: { status: string }) =>
            t.status === 'in_progress' || t.status === 'validating'
          ) ?? null
        } catch { /* non-critical */ }

        if (!status || status.status === 'none') {
          // No pipeline — but might have a manual task running
          if (activeTask) {
            // Populate state from DB so UI is correct before SSE events arrive (fixes T1)
            setState(prev => ({
              ...prev,
              isRunning: true,
              currentTaskId: activeTask.id,
              currentTaskTitle: activeTask.title,
              currentStage: activeTask.stage,
              taskSessionKeys: activeTask.last_session_key
                ? { ...prev.taskSessionKeys, [activeTask.id]: activeTask.last_session_key }
                : prev.taskSessionKeys,
            }))
            connectSse()
          }
          return
        }

        // Restore state from backend pipeline status
        // Also merge active task session key from DB (fixes T1 for pipeline runs)
        const pipelineSessionKeys = (status.status === 'running' || status.status === 'paused')
          ? (status.taskSessionKeys || {}) : {}
        // If active task has a session key in DB, ensure it's in the map
        if (activeTask?.last_session_key && activeTask?.id) {
          pipelineSessionKeys[activeTask.id] = pipelineSessionKeys[activeTask.id] || activeTask.last_session_key
        }

        setState(prev => ({
          ...prev,
          isRunning: status.status === 'running',
          currentTaskId: (status.status === 'running' && status.current_task_id)
            ? status.current_task_id
            : activeTask?.id ?? null,
          currentStage: (status.status === 'running' || status.status === 'paused') ? (status.current_stage || null) : null,
          tasksCompleted: status.tasks_completed || 0,
          stagesCompleted: status.stages_completed || 0,
          error: status.error || null,
          resumeFromStage: status.status === 'paused' ? (status.current_stage || null) : null,
          log: Array.isArray(status.log)
            ? status.log
                .map((e: Record<string, any>) =>
                  e.message ? { time: formatTimeFromIso(e.time), message: e.message }
                             : formatRawLogEntry(e)
                )
                .filter((e: { time: string; message: string } | null): e is { time: string; message: string } => e !== null)
            : prev.log,
          taskSessionKeys: pipelineSessionKeys,
          lastActivity: {},
        }))

        // Connect SSE if pipeline running OR any task is active
        if (status.status === 'running' || activeTask) {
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
      sseConnectedRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // ─── Self-correction: detect when pipeline already finished ──────────
  // If frontend thinks pipeline is running but backend disagrees, sync state
  useEffect(() => {
    if (!state.isRunning) return
    const interval = setInterval(async () => {
      try {
        const status = await fetchJson(`${API_BASE}/projects/${projectId}/pipeline/status`)
        if (!status || status.status === 'none') return
        // Backend says pipeline is no longer running — sync frontend state
        if (status.status !== 'running') {
          setState(prev => {
            if (!prev.isRunning) return prev
            return {
              ...prev,
              isRunning: false,
              currentTaskId: null,
              currentTaskTitle: null,
              error: status.error || prev.error,
              resumeFromStage: status.status === 'paused' ? (status.current_stage || null) : null,
            }
          })
          eventSourceRef.current?.close()
          sseConnectedRef.current = false
          queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
        }
      } catch { /* non-critical */ }
    }, 5000)
    return () => clearInterval(interval)
  }, [state.isRunning, projectId, queryClient])

  // ─── Connect for manual task run ──────────────────────────────────────

  const connectForManualRun = useCallback((): Promise<void> => {
    return connectSse()
  }, [connectSse])

  // ─── Start pipeline ───────────────────────────────────────────────────

  const start = useCallback(async (_tasks: unknown, currentStage: string) => {
    setState({
      isRunning: true, currentTaskId: null, currentTaskTitle: null,
      currentStage, tasksCompleted: 0, stagesCompleted: 0,
      error: null,
      log: [{ time: formatTime(), message: `🚀 Starting pipeline from ${currentStage} stage...` }],
      taskSessionKeys: {}, lastActivity: {},
      resumeFromStage: null,
    })

    // Wait for SSE to open before triggering pipeline so we don't miss early events
    const sseReady = connectSse()
    await sseReady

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
      sseConnectedRef.current = false
    }
  }, [projectId, connectSse, addLog])

  // ─── Cancel pipeline ──────────────────────────────────────────────────

  const cancel = useCallback(async () => {
    addLog('⏹ Cancelling...')
    try {
      const result = await fetchJson(`${API_BASE}/projects/${projectId}/pipeline/cancel`, {
        method: 'POST',
      })
      // Pipeline already finished (errored/completed/cancelled) before cancel reached it
      if (result.cancelled === false && result.actualStatus) {
        const terminalStatus = result.actualStatus
        setState(prev => ({
          ...prev,
          isRunning: false,
          currentTaskId: null,
          currentTaskTitle: null,
          error: terminalStatus === 'error' ? (prev.error || 'Pipeline ended before cancel') : prev.error,
        }))
        addLog(`ℹ Pipeline already ${terminalStatus}`)
        eventSourceRef.current?.close()
        sseConnectedRef.current = false
        queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      }
    } catch (err) {
      addLog(`⚠️ Cancel failed: ${(err as Error).message}`)
    }
  }, [projectId, addLog, queryClient])

  // ─── Clear log ────────────────────────────────────────────────────────

  const clearLog = useCallback(() => {
    setState({
      isRunning: false, currentTaskId: null, currentTaskTitle: null,
      currentStage: null, tasksCompleted: 0, stagesCompleted: 0,
      error: null, log: [], taskSessionKeys: {}, lastActivity: {},
      resumeFromStage: null,
    })
  }, [])

  // Clear stale resume state (call after sendBack / external stage changes)
  const clearResumeStage = useCallback(() => {
    setState(prev => ({ ...prev, resumeFromStage: null }))
  }, [])

  return { ...state, start, cancel, clearLog, clearResumeStage, connectForManualRun }
}
