/**
 * usePipelineRunner — orchestrates automatic task execution across stages.
 * Runs queued tasks sequentially, relying on backend auto-approve/auto-advance.
 * Stops on: manual review stage, error, no more tasks, or user cancel.
 *
 * State persists to localStorage — survives page refresh and navigation.
 * On remount, reconnects: checks if the current task completed while away.
 */
import { useState, useRef, useCallback, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { gateway } from '@/services'
import { sendMessage, getChatHistory, abortChat } from '@/services/ChatService'
import { patchSession } from '@/services/SessionService'
import { transitionTask } from '@/services/TaskService'
import { getTaskPrompt, createDeliverable } from '@/services/OrchestratorService'
import { getStageSettings } from '@/services/ProjectService'
import type { StageSettingsMap } from '@/services/ProjectService'

interface PipelineTask {
  id: string
  title: string
  stage: string
  status: string
  department_id?: string
  priority?: string
  sort_order?: number
  validation_attempts?: number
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
}

/** Persisted subset — what we save to localStorage */
interface PersistedPipeline {
  projectId: string
  isRunning: boolean
  currentTaskId: string | null
  currentTaskTitle: string | null
  currentStage: string | null
  currentSessionKey: string | null
  tasksCompleted: number
  stagesCompleted: number
  error: string | null
  log: { time: string; message: string }[]
}

const STORAGE_KEY = 'ps-pipeline-state'

const STAGE_EMOJIS: Record<string, string> = {
  spec: '📐', design: '🎨', build: '🔨', test: '🧪', launch: '🚀',
  maintain: '🔧', grow: '📈',
}

const TASK_COMPLETE_MARKER = '<!--TASK_COMPLETE-->'

function extractTextFromEventMessage(message: unknown): string {
  if (!message) return ''
  if (typeof message === 'string') return message
  if (Array.isArray(message)) {
    return message
      .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
      .map((b: any) => b.text)
      .join('\n')
  }
  if (typeof message === 'object' && 'text' in (message as any)) {
    return String((message as any).text)
  }
  return ''
}

function extractFilePaths(text: string): string[] {
  const paths: string[] = []
  const regex = /(?:docs|src|tests|scripts)\/[\w\-./]+\.(?:md|ts|tsx|js|jsx|json|css|html)/g
  let m
  while ((m = regex.exec(text)) !== null) {
    if (!paths.includes(m[0])) paths.push(m[0])
  }
  return paths
}

// ─── localStorage helpers ───────────────────────────────────────────────

function loadPersistedState(projectId: string): PersistedPipeline | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as PersistedPipeline
    if (data.projectId !== projectId) return null
    return data
  } catch { return null }
}

function savePersistedState(data: PersistedPipeline) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch { /* localStorage full or unavailable */ }
}

function clearPersistedState() {
  try { localStorage.removeItem(STORAGE_KEY) } catch {}
}

// ─── Reconnect: check if a task completed while we were away ────────────

async function checkTaskCompletion(
  sessionKey: string,
  taskId: string,
  projectId: string,
  departmentId?: string,
  model?: string,
): Promise<{ completed: boolean; response?: string }> {
  try {
    const { messages } = await getChatHistory(sessionKey, 200)
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i]
      if (msg.role !== 'assistant') continue
      const blocks = Array.isArray(msg.content) ? msg.content : []
      const fullText = blocks
        .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
        .map((b: any) => b.text)
        .join('\n')
      if (fullText.includes(TASK_COMPLETE_MARKER)) {
        return { completed: true, response: fullText.replace(TASK_COMPLETE_MARKER, '').trim() }
      }
    }
    return { completed: false }
  } catch {
    return { completed: false }
  }
}

// ─── Hook ───────────────────────────────────────────────────────────────

export function usePipelineRunner(projectId: string) {
  const queryClient = useQueryClient()
  const cancelledRef = useRef(false)
  const sessionKeyRef = useRef<string | null>(null)
  const runningRef = useRef(false)

  // Initialize state from localStorage if available
  const [state, setState] = useState<PipelineState>(() => {
    const persisted = loadPersistedState(projectId)
    if (persisted) {
      return {
        isRunning: persisted.isRunning,
        currentTaskId: persisted.currentTaskId,
        currentTaskTitle: persisted.currentTaskTitle,
        currentStage: persisted.currentStage,
        tasksCompleted: persisted.tasksCompleted,
        stagesCompleted: persisted.stagesCompleted,
        error: persisted.error,
        log: persisted.log,
      }
    }
    return {
      isRunning: false, currentTaskId: null, currentTaskTitle: null,
      currentStage: null, tasksCompleted: 0, stagesCompleted: 0,
      error: null, log: [],
    }
  })

  const stateRef = useRef(state)
  stateRef.current = state

  // Persist state to localStorage on every change
  useEffect(() => {
    const data: PersistedPipeline = {
      projectId,
      ...state,
      currentSessionKey: sessionKeyRef.current,
    }
    if (state.isRunning || state.log.length > 0) {
      savePersistedState(data)
    } else {
      clearPersistedState()
    }
  }, [state, projectId])

  const addLog = useCallback((message: string) => {
    const time = new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    setState(prev => ({ ...prev, log: [...prev.log, { time, message }] }))
  }, [])

  // ─── Reconnect on mount: check if task completed while away ─────────

  useEffect(() => {
    const persisted = loadPersistedState(projectId)
    if (!persisted || !persisted.isRunning || !persisted.currentTaskId || !persisted.currentSessionKey) return
    if (runningRef.current) return // Already running (React strict mode double-mount)

    // The pipeline was running when we left. Check if the task completed.
    const reconnect = async () => {
      runningRef.current = true
      sessionKeyRef.current = persisted.currentSessionKey

      addLog('🔄 Reconnecting — checking task status...')

      const result = await checkTaskCompletion(
        persisted.currentSessionKey!,
        persisted.currentTaskId!,
        projectId,
      )

      if (result.completed && result.response) {
        addLog(`✅ Task completed while away: ${persisted.currentTaskTitle}`)

        // Capture the deliverable
        try {
          const filePaths = extractFilePaths(result.response)
          await createDeliverable({
            task_id: persisted.currentTaskId!,
            project_id: projectId,
            content: result.response,
            summary: result.response.slice(0, 200),
            files_json: filePaths.length > 0 ? JSON.stringify(filePaths.map(p => ({ path: p, status: 'created' }))) : undefined,
          })
          setState(prev => ({ ...prev, tasksCompleted: prev.tasksCompleted + 1 }))
          await queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
        } catch (err) {
          addLog(`⚠️ Failed to capture deliverable: ${(err as Error).message}`)
        }

        // Mark pipeline as no longer running — user can restart for remaining tasks
        setState(prev => ({
          ...prev,
          isRunning: false,
          currentTaskId: null,
          currentTaskTitle: null,
        }))
        addLog('⏸ Pipeline paused — press Run Pipeline to continue remaining tasks')
      } else {
        // Task not yet complete — it may still be running on the gateway
        addLog(`⏳ Task "${persisted.currentTaskTitle}" still in progress — listening for completion...`)

        // Re-attach event listener for this session
        listenForCompletion(
          persisted.currentSessionKey!,
          persisted.currentTaskId!,
          persisted.currentTaskTitle || 'Task',
        )
      }
    }
    reconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // ─── Listen for task completion (shared by run and reconnect) ─────────

  const listenForCompletion = useCallback((
    sessionKey: string,
    taskId: string,
    taskTitle: string,
  ) => {
    const TASK_TIMEOUT_MS = 30 * 60 * 1000
    const STALL_CHECK_MS = 2 * 60 * 1000
    const STALL_THRESHOLD_MS = 5 * 60 * 1000
    const MAX_NUDGES = 2

    const promise = new Promise<string>((resolve, reject) => {
      let settled = false
      let lastEventAt = Date.now()
      let nudgeCount = 0
      const cleanup = () => {
        settled = true
        clearInterval(cancelCheck)
        clearInterval(stallCheck)
        clearTimeout(timeout)
      }

      const checkHistoryForCompletion = async (): Promise<string | null> => {
        try {
          const { messages: history } = await getChatHistory(sessionKey, 200)
          for (let i = history.length - 1; i >= 0; i--) {
            const msg = history[i]
            if (msg.role !== 'assistant') continue
            const blocks = Array.isArray(msg.content) ? msg.content : []
            const fullText = blocks
              .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
              .map((b: any) => b.text)
              .join('\n')
            if (fullText.includes(TASK_COMPLETE_MARKER)) {
              return fullText.replace(TASK_COMPLETE_MARKER, '').trim()
            }
          }
        } catch { /* ignore */ }
        return null
      }

      // Immediately check history on reconnect — task may have completed while page was away
      checkHistoryForCompletion().then(result => {
        if (result !== null && !settled) {
          cleanup()
          resolve(result)
        }
      })

      const unsub = gateway.onEvent(async (ev: any) => {
        if (settled) return
        if (cancelledRef.current) { cleanup(); unsub(); reject(new Error('Pipeline cancelled')); return }
        if (ev.event !== 'chat' || !ev.payload) return
        const p = ev.payload as any
        if (p.sessionKey !== sessionKey && p.session !== sessionKey) return
        lastEventAt = Date.now()
        if (p.state === 'error') { cleanup(); unsub(); reject(new Error(p.errorMessage || 'Task failed')); return }
        if (p.state === 'final' || p.state === 'aborted') {
          const eventText = extractTextFromEventMessage(p.message)
          if (eventText && eventText.includes(TASK_COMPLETE_MARKER)) {
            cleanup(); unsub()
            resolve(eventText.replace(TASK_COMPLETE_MARKER, '').trim())
            return
          }
          const histResult = await checkHistoryForCompletion()
          if (histResult !== null) {
            cleanup(); unsub()
            resolve(histResult)
            return
          }
        }
      })

      const cancelCheck = setInterval(() => {
        if (cancelledRef.current && !settled) { cleanup(); unsub(); reject(new Error('Pipeline cancelled')) }
      }, 1000)

      // Stall detection with history check + nudge
      const stallCheck = setInterval(async () => {
        if (settled || cancelledRef.current) return
        const sinceLastEvent = Date.now() - lastEventAt

        const histResult = await checkHistoryForCompletion()
        if (histResult !== null) {
          cleanup(); unsub()
          resolve(histResult)
          return
        }

        if (sinceLastEvent > STALL_THRESHOLD_MS && nudgeCount < MAX_NUDGES) {
          nudgeCount++
          addLog(`⚠️ Reconnected task stalled — nudging (attempt ${nudgeCount}/${MAX_NUDGES})...`)
          try {
            await sendMessage(sessionKey, 'Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with <!--TASK_COMPLETE--> on its own line.')
            lastEventAt = Date.now()
          } catch { /* ignore */ }
        }
      }, STALL_CHECK_MS)

      const timeout = setTimeout(() => {
        if (!settled) { cleanup(); unsub(); reject(new Error(`Task timed out after ${TASK_TIMEOUT_MS / 60000} minutes`)) }
      }, TASK_TIMEOUT_MS)
    })

    // Handle the completion
    promise.then(async (response) => {
      addLog(`✅ Completed: ${taskTitle}`)
      try {
        const filePaths = extractFilePaths(response)
        await createDeliverable({
          task_id: taskId,
          project_id: projectId,
          content: response,
          summary: response.slice(0, 200),
          files_json: filePaths.length > 0 ? JSON.stringify(filePaths.map(p => ({ path: p, status: 'created' }))) : undefined,
        })
        setState(prev => ({ ...prev, tasksCompleted: prev.tasksCompleted + 1 }))
        await queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
        await queryClient.invalidateQueries({ queryKey: ['kanban'] })
      } catch (err) {
        addLog(`⚠️ Failed to capture deliverable: ${(err as Error).message}`)
      }
      // Pipeline pauses after reconnect capture — user re-triggers for next tasks
      setState(prev => ({ ...prev, isRunning: false, currentTaskId: null, currentTaskTitle: null }))
      addLog('⏸ Pipeline paused — press Run Pipeline to continue')
      runningRef.current = false
    }).catch((err) => {
      const msg = (err as Error).message
      if (msg === 'Pipeline cancelled') {
        addLog('⏹ Pipeline cancelled')
      } else {
        addLog(`❌ Failed: ${taskTitle} — ${msg}`)
        try { transitionTask(taskId, 'queued') } catch {}
      }
      setState(prev => ({ ...prev, isRunning: false, error: msg === 'Pipeline cancelled' ? null : msg, currentTaskId: null }))
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      runningRef.current = false
    })
  }, [projectId, queryClient, addLog])

  // ─── Run a single task ────────────────────────────────────────────────

  const runSingleTask = useCallback(async (task: PipelineTask): Promise<boolean> => {
    if (cancelledRef.current) return false

    setState(prev => ({
      ...prev,
      currentTaskId: task.id,
      currentTaskTitle: task.title,
      currentStage: task.stage,
    }))
    addLog(`▶ Running: ${task.title} (${task.stage})`)

    try {
      await transitionTask(task.id, 'in_progress')
      await queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })

      const { prompt, sessionKey, model } = await getTaskPrompt(task.id)
      sessionKeyRef.current = sessionKey

      const emoji = STAGE_EMOJIS[task.stage] || '📋'
      const label = `${emoji} ${task.title}`

      const { runId, error } = await sendMessage(sessionKey, prompt)

      // Set session label + model AFTER sendMessage creates the session
      patchSession(sessionKey, { ...(model ? { model } : {}), label }).catch(() => {})
      if (error) throw new Error(error.message)
      if (!runId) throw new Error('Send succeeded but no runId returned')

      // Wait for TASK_COMPLETE with stall detection + auto-retry
      const TASK_TIMEOUT_MS = 30 * 60 * 1000
      const STALL_CHECK_MS = 2 * 60 * 1000   // Check every 2 min
      const STALL_THRESHOLD_MS = 5 * 60 * 1000 // 5 min with no events = stalled
      const MAX_NUDGES = 2

      const response = await new Promise<string>((resolve, reject) => {
        if (cancelledRef.current) { reject(new Error('Pipeline cancelled')); return }

        let settled = false
        let lastEventAt = Date.now()
        let nudgeCount = 0
        const cleanup = () => {
          settled = true
          clearInterval(cancelCheck)
          clearInterval(stallCheck)
          clearTimeout(timeout)
        }

        // Helper: check chat history for TASK_COMPLETE
        const checkHistoryForCompletion = async (): Promise<string | null> => {
          try {
            const { messages: history } = await getChatHistory(sessionKey, 200)
            for (let i = history.length - 1; i >= 0; i--) {
              const msg = history[i]
              if (msg.role !== 'assistant') continue
              const blocks = Array.isArray(msg.content) ? msg.content : []
              const fullText = blocks
                .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
                .map((b: any) => b.text)
                .join('\n')
              if (fullText.includes(TASK_COMPLETE_MARKER)) {
                return fullText.replace(TASK_COMPLETE_MARKER, '').trim()
              }
            }
          } catch { /* ignore */ }
          return null
        }

        const unsub = gateway.onEvent(async (ev: any) => {
          if (settled) return
          if (cancelledRef.current) { cleanup(); unsub(); reject(new Error('Pipeline cancelled')); return }
          if (ev.event !== 'chat' || !ev.payload) return
          const p = ev.payload as any
          if (p.sessionKey !== sessionKey && p.session !== sessionKey) return
          lastEventAt = Date.now()
          if (p.state === 'error') { cleanup(); unsub(); reject(new Error(p.errorMessage || 'Task failed')); return }
          if (p.state === 'final' || p.state === 'aborted') {
            const eventText = extractTextFromEventMessage(p.message)
            if (eventText && eventText.includes(TASK_COMPLETE_MARKER)) {
              cleanup(); unsub()
              resolve(eventText.replace(TASK_COMPLETE_MARKER, '').trim())
              return
            }
            const histResult = await checkHistoryForCompletion()
            if (histResult !== null) {
              cleanup(); unsub()
              resolve(histResult)
              return
            }
          }
        })

        const cancelCheck = setInterval(() => {
          if (cancelledRef.current && !settled) { cleanup(); unsub(); reject(new Error('Pipeline cancelled')) }
        }, 1000)

        // Stall detection: if no events for STALL_THRESHOLD_MS, check history then nudge
        const stallCheck = setInterval(async () => {
          if (settled || cancelledRef.current) return
          const sinceLastEvent = Date.now() - lastEventAt

          // First: always check history — agent may have completed silently
          const histResult = await checkHistoryForCompletion()
          if (histResult !== null) {
            cleanup(); unsub()
            resolve(histResult)
            return
          }

          // If stalled and under nudge limit, resend prompt to wake the agent
          if (sinceLastEvent > STALL_THRESHOLD_MS && nudgeCount < MAX_NUDGES) {
            nudgeCount++
            addLog(`⚠️ Task appears stalled (no activity for ${Math.round(sinceLastEvent / 60000)}min) — nudging agent (attempt ${nudgeCount}/${MAX_NUDGES})...`)
            try {
              await sendMessage(sessionKey, 'Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with <!--TASK_COMPLETE--> on its own line.')
              lastEventAt = Date.now()
            } catch (e) {
              addLog(`⚠️ Nudge failed: ${(e as Error).message}`)
            }
          }
        }, STALL_CHECK_MS)

        const timeout = setTimeout(() => {
          if (!settled) { cleanup(); unsub(); reject(new Error(`Task timed out after ${TASK_TIMEOUT_MS / 60000} minutes`)) }
        }, TASK_TIMEOUT_MS)
      })

      const filePaths = extractFilePaths(response)
      await createDeliverable({
        task_id: task.id,
        project_id: projectId,
        department_id: task.department_id || undefined,
        content: response,
        summary: response.slice(0, 200),
        files_json: filePaths.length > 0 ? JSON.stringify(filePaths.map(p => ({ path: p, status: 'created' }))) : undefined,
      })

      addLog(`✅ Completed: ${task.title}`)
      setState(prev => ({ ...prev, tasksCompleted: prev.tasksCompleted + 1 }))
      sessionKeyRef.current = null

      await queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      await queryClient.invalidateQueries({ queryKey: ['kanban'] })

      return true
    } catch (err) {
      const msg = (err as Error).message
      if (msg === 'Pipeline cancelled') {
        addLog('⏹ Pipeline cancelled by user')
        return false
      }
      addLog(`❌ Failed: ${task.title} — ${msg}`)
      try { await transitionTask(task.id, 'queued') } catch {}
      await queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      setState(prev => ({ ...prev, error: msg }))
      return false
    }
  }, [projectId, queryClient, addLog])

  // ─── Start pipeline ───────────────────────────────────────────────────

  const start = useCallback(async (tasks: PipelineTask[], currentStage: string) => {
    cancelledRef.current = false
    runningRef.current = true
    setState({
      isRunning: true, currentTaskId: null, currentTaskTitle: null,
      currentStage: currentStage, tasksCompleted: 0, stagesCompleted: 0,
      error: null, log: [],
    })

    let settings: StageSettingsMap
    try { settings = await getStageSettings(projectId) } catch { settings = {} }

    addLog(`🚀 Pipeline started from ${currentStage} stage`)

    const stageOrder = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
    const startIdx = stageOrder.indexOf(currentStage)
    if (startIdx < 0) {
      setState(prev => ({ ...prev, isRunning: false, error: 'Invalid stage' }))
      runningRef.current = false
      return
    }

    let stagesProcessed = 0

    for (let si = startIdx; si < stageOrder.length; si++) {
      if (cancelledRef.current) break
      const stage = stageOrder[si]
      const stageSetting = settings[stage]

      if (si > startIdx) {
        if (!stageSetting || stageSetting.approval_mode !== 'auto') {
          addLog(`⏸ Stopping at ${stage} stage — manual review required`)
          break
        }
        stagesProcessed++
        setState(prev => ({ ...prev, stagesCompleted: stagesProcessed, currentStage: stage }))
        addLog(`➡️ Advanced to ${stage} stage`)
      }

      const freshData = await queryClient.fetchQuery({
        queryKey: ['project-detail', projectId],
        staleTime: 0,
      }) as any
      const freshProject = freshData?.project
      const freshTasks: PipelineTask[] = freshProject?.tasks || tasks

      const projectStageOrder = stageOrder.indexOf(freshProject?.stage)
      if (projectStageOrder > si) {
        addLog(`⏭ Project already advanced past ${stage}`)
        continue
      }

      const stageTasks = freshTasks
        .filter((t: PipelineTask) => t.stage === stage && t.status === 'queued')
        .sort((a: PipelineTask, b: PipelineTask) => (a.sort_order ?? 0) - (b.sort_order ?? 0))

      if (stageTasks.length === 0) {
        addLog(`⏭ No queued tasks in ${stage} — skipping`)
        continue
      }

      addLog(`📋 ${stageTasks.length} task${stageTasks.length > 1 ? 's' : ''} in ${stage}`)

      for (const task of stageTasks) {
        if (cancelledRef.current) break
        const ok = await runSingleTask(task)
        if (!ok) {
          setState(prev => ({ ...prev, isRunning: false }))
          runningRef.current = false
          return
        }
        await new Promise(r => setTimeout(r, 1000))
      }
    }

    addLog('🏁 Pipeline complete')
    setState(prev => ({
      ...prev, isRunning: false, currentTaskId: null, currentTaskTitle: null,
    }))
    runningRef.current = false
  }, [projectId, queryClient, addLog, runSingleTask])

  // ─── Cancel ───────────────────────────────────────────────────────────

  const cancel = useCallback(async () => {
    cancelledRef.current = true
    addLog('⏹ Cancelling...')

    // Force-abort the current session and reset the task
    const currentTask = stateRef.current.currentTaskId
    const currentSession = sessionKeyRef.current
    if (currentSession) {
      try { await abortChat(currentSession, '') } catch { /* best effort */ }
    }
    if (currentTask) {
      try { await transitionTask(currentTask, 'queued') } catch { /* best effort */ }
    }

    setState(prev => ({ ...prev, isRunning: false, currentTaskId: null, currentTaskTitle: null, error: null }))
    runningRef.current = false
    addLog('⏹ Pipeline cancelled')
  }, [addLog])

  // ─── Clear log (for dismissing completed/errored pipeline) ────────────

  const clearLog = useCallback(() => {
    setState({
      isRunning: false, currentTaskId: null, currentTaskTitle: null,
      currentStage: null, tasksCompleted: 0, stagesCompleted: 0,
      error: null, log: [],
    })
    clearPersistedState()
  }, [])

  return { ...state, start, cancel, clearLog }
}
