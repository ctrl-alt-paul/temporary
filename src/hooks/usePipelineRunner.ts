/**
 * usePipelineRunner — orchestrates automatic task execution across stages.
 * Runs queued tasks sequentially, relying on backend auto-approve/auto-advance.
 * Stops on: manual review stage, error, no more tasks, or user cancel.
 */
import { useState, useRef, useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { gateway } from '@/services'
import { sendMessage, getChatHistory } from '@/services/ChatService'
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


/** Extract file paths mentioned in agent summary (e.g. "Written to docs/spec.md") */
function extractFilePaths(text: string): string[] {
  const paths: string[] = []
  // Match docs/... paths and other common project file paths
  const regex = /(?:docs|src|tests|scripts)\/[\w\-./]+\.(?:md|ts|tsx|js|jsx|json|css|html)/g
  let m
  while ((m = regex.exec(text)) !== null) {
    if (!paths.includes(m[0])) paths.push(m[0])
  }
  return paths
}
export function usePipelineRunner(projectId: string) {
  const queryClient = useQueryClient()
  const cancelledRef = useRef(false)
  const [state, setState] = useState<PipelineState>({
    isRunning: false,
    currentTaskId: null,
    currentTaskTitle: null,
    currentStage: null,
    tasksCompleted: 0,
    stagesCompleted: 0,
    error: null,
    log: [],
  })

  const addLog = useCallback((message: string) => {
    const time = new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    setState(prev => ({ ...prev, log: [...prev.log, { time, message }] }))
  }, [])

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
      // Invalidate immediately so UI shows task as in_progress
      await queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      const { prompt, sessionKey, model } = await getTaskPrompt(task.id)
      const emoji = STAGE_EMOJIS[task.stage] || '📋'
      const label = `${emoji} ${task.title}`
      await patchSession(sessionKey, { ...(model ? { model } : {}), label })

      const { runId, error } = await sendMessage(sessionKey, prompt)
      if (error) throw new Error(error.message)
      if (!runId) throw new Error('Send succeeded but no runId returned')

      // Wait for task completion — listen for final event, then fetch full response from history
      const TASK_TIMEOUT_MS = 10 * 60 * 1000 // 10 minutes per task
      const response = await new Promise<string>((resolve, reject) => {
        if (cancelledRef.current) { reject(new Error('Pipeline cancelled')); return }

        let settled = false
        const cleanup = () => { settled = true; clearInterval(cancelCheck); clearTimeout(timeout) }

        const unsub = gateway.onEvent(async (ev: any) => {
          if (settled) return
          if (cancelledRef.current) { cleanup(); unsub(); reject(new Error('Pipeline cancelled')); return }
          if (ev.event !== 'chat' || !ev.payload) return
          const p = ev.payload as any
          if (p.sessionKey !== sessionKey && p.session !== sessionKey) return
          if (p.state === 'error') { cleanup(); unsub(); reject(new Error(p.errorMessage || 'Task failed')); return }
          if (p.state === 'final' || p.state === 'aborted') {
            // First try: check event payload (fast path for small responses)
            const eventText = extractTextFromEventMessage(p.message)
            if (eventText && eventText.includes(TASK_COMPLETE_MARKER)) {
              cleanup(); unsub()
              resolve(eventText.replace(TASK_COMPLETE_MARKER, '').trim())
              return
            }

            // Fallback: fetch full response from chat history (handles truncated events)
            try {
              const { messages: history } = await getChatHistory(sessionKey, 200)
              // Find the last assistant message with TASK_COMPLETE
              for (let i = history.length - 1; i >= 0; i--) {
                const msg = history[i]
                if (msg.role !== 'assistant') continue
                const blocks = Array.isArray(msg.content) ? msg.content : []
                const fullText = blocks
                  .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
                  .map((b: any) => b.text)
                  .join('\n')
                if (fullText.includes(TASK_COMPLETE_MARKER)) {
                  cleanup(); unsub()
                  resolve(fullText.replace(TASK_COMPLETE_MARKER, '').trim())
                  return
                }
              }
            } catch (histErr) {
              // History fetch failed — continue listening for more events
              console.warn('[Pipeline] History fetch failed, continuing to listen:', histErr)
              return
            }

            // No TASK_COMPLETE found in event or history — agent may still be working
            // (multi-turn: tool calls produce intermediate final events)
          }
        })

        // Periodic cancel check (catches cancel when no events are flowing)
        const cancelCheck = setInterval(() => {
          if (cancelledRef.current && !settled) {
            cleanup(); unsub(); reject(new Error('Pipeline cancelled'))
          }
        }, 1000)

        // Timeout
        const timeout = setTimeout(() => {
          if (!settled) {
            cleanup(); unsub(); reject(new Error(`Task timed out after ${TASK_TIMEOUT_MS / 60000} minutes`))
          }
        }, TASK_TIMEOUT_MS)
      })

      // Create deliverable (backend handles auto-approve + auto-advance)
      const filePaths = extractFilePaths(response)
      await createDeliverable({
        task_id: task.id,
        project_id: projectId,
        department_id: task.department_id || undefined,
        content: response,
        summary: response.slice(0, 200),
        model_used: model || undefined,
        session_key: sessionKey,
        files_json: filePaths.length > 0 ? JSON.stringify(filePaths.map(p => ({ path: p, status: 'created' }))) : undefined,
      })

      addLog(`✅ Completed: ${task.title}`)
      setState(prev => ({ ...prev, tasksCompleted: prev.tasksCompleted + 1 }))

      // Invalidate to pick up auto-approve/advance changes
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

  const start = useCallback(async (tasks: PipelineTask[], currentStage: string) => {
    cancelledRef.current = false
    setState({
      isRunning: true,
      currentTaskId: null,
      currentTaskTitle: null,
      currentStage: currentStage,
      tasksCompleted: 0,
      stagesCompleted: 0,
      error: null,
      log: [],
    })

    // Load stage settings to know which stages are auto
    let settings: StageSettingsMap
    try {
      settings = await getStageSettings(projectId)
    } catch {
      settings = {}
    }

    addLog(`🚀 Pipeline started from ${currentStage} stage`)

    // Group tasks by stage in execution order
    const stageOrder = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
    const startIdx = stageOrder.indexOf(currentStage)
    if (startIdx < 0) {
      setState(prev => ({ ...prev, isRunning: false, error: 'Invalid stage' }))
      return
    }

    let stagesProcessed = 0

    for (let si = startIdx; si < stageOrder.length; si++) {
      if (cancelledRef.current) break
      const stage = stageOrder[si]
      const stageSetting = settings[stage]

      // Skip stages we're past (except current)
      if (si > startIdx) {
        // Check if this stage is auto — if not, stop
        if (!stageSetting || stageSetting.approval_mode !== 'auto') {
          addLog(`⏸ Stopping at ${stage} stage — manual review required`)
          break
        }
        stagesProcessed++
        setState(prev => ({ ...prev, stagesCompleted: stagesProcessed, currentStage: stage }))
        addLog(`➡️ Advanced to ${stage} stage`)
      }

      // Re-fetch project to pick up auto-advance and get fresh task list
      const freshData = await queryClient.fetchQuery({
        queryKey: ['project-detail', projectId],
        staleTime: 0,
      }) as any
      const freshProject = freshData?.project
      const freshTasks: PipelineTask[] = freshData?.project?.tasks || freshData?.tasks || tasks

      // If the project has already advanced past this stage (backend auto-advance), skip it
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
          return
        }
        // Small delay between tasks to let backend settle
        await new Promise(r => setTimeout(r, 1000))
      }
    }

    addLog('🏁 Pipeline complete')
    setState(prev => ({
      ...prev,
      isRunning: false,
      currentTaskId: null,
      currentTaskTitle: null,
    }))
  }, [projectId, queryClient, addLog, runSingleTask])

  const cancel = useCallback(() => {
    cancelledRef.current = true
    addLog('⏹ Cancelling...')
  }, [addLog])

  return { ...state, start, cancel }
}
