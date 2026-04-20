/**
 * Project Chat page — split-panel (chat left, canvas right) for directing project changes.
 * Uses Claude CLI via SSE streaming for multi-turn conversation with repo access.
 * Phase D: Claude CLI integration, structured operations, SSE streaming.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Loader2, MessageSquare, LayoutGrid, Pin,
  X as XIcon, Plus, MoreVertical, History, Check, RefreshCw, Settings,
} from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { useChatDraft } from '@/hooks/useChatDraft'
import { ProjectChatCanvas } from '@/features/project/ProjectChatCanvas'
import { ApplyReviewDialog } from '@/features/project/ApplyReviewDialog'
import { AnalysisProgressCard } from '@/features/project/AnalysisProgressCard'
import { SessionHistoryDropdown } from '@/features/project/SessionHistoryDropdown'
import { SessionTranscriptViewer } from '@/features/project/SessionTranscriptViewer'
import { OverflowMenu } from '@/features/project/OverflowMenu'
import { ChatInputBar } from '@/features/chat/ChatInputBar'
import { PinToCanvasMenu } from '@/features/chat/PinToCanvasMenu'
import {
  getProjectChatData, addMessage,
  addCanvasItem, updateCanvasItem as updateCanvasItemApi, deleteCanvasItem,
  applyCanvasItems, triggerAnalysis, getChatModelInfo, resolveEffectiveChatModel,
  ensureSession, createSession, updateSession,
  deleteSession, clearNeedsAssessment, setChatModel,
  streamChatMessage, getSyncContext, getPostApplyContext,
  getReviewModelInfo, resolveEffectiveReviewModel, setReviewModel,
  CANVAS_SECTIONS, SECTION_LABELS,
} from '@/services/ProjectChatService'
import type { ChatModelInfo, ReviewModelInfo, StreamEvent, ResponseMode } from '@/services/ProjectChatService'
import type {
  ProjectCanvasState, ProjectChatSection,
  ProjectChatMessage, ApplyResult, ProjectChatSession,
} from '@/services/ProjectChatService'
import { getEngineModels } from '@/services/ProjectService'
import type { EngineModelsMap, EngineModel } from '@/types/project'
import { getProjectDetail } from '@/services/ProjectService'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { ChatSettingsDialog } from '@/components/ui/ChatSettingsDialog'
import { getProjectChatSettings, updateProjectChatSettings } from '@/services/ChatSettingsService'
import type { ChatSurfaceSettings } from '@/services/ChatSettingsService'

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Format token cost for display */
function formatCost(cost: number | null | undefined): string {
  if (cost == null || cost === 0) return ''
  return `$${cost.toFixed(4)}`
}

/** Format token count for display */
function formatTokens(usage: Record<string, number> | null | undefined): string {
  if (!usage) return ''
  const inp = usage.input_tokens || usage.inputTokens || 0
  const out = usage.output_tokens || usage.outputTokens || 0
  if (!inp && !out) return ''
  return `${inp.toLocaleString()}↑ ${out.toLocaleString()}↓`
}

// ─── Main page component ────────────────────────────────────────────────────

export default function ProjectChat() {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()

  const reviewMode = searchParams.get('mode') as 'review_project' | 'review_task' | null
  const reviewTaskId = searchParams.get('taskId')
  const isReviewMode = reviewMode === 'review_project' || reviewMode === 'review_task'
  const [reviewType, setReviewType] = useState(searchParams.get('reviewType') || 'execution')

  // ─── State ──────────────────────────────────────────────────────────────

  const { draft: input, setDraft: setInput } = useChatDraft(projectId ? `project-chat:${projectId}` : '')
  const [sending, setSending] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [mobileTab, setMobileTab] = useState<'chat' | 'canvas'>('chat')
  const [flashSections, setFlashSections] = useState<Set<string>>(new Set())
  const [showApplyDialog, setShowApplyDialog] = useState(false)
  const [pinMenu, setPinMenu] = useState<{ x: number; y: number; messageId: string; text: string } | null>(null)
  const [analysing, setAnalysing] = useState(false)
  const [analysisElapsed, setAnalysisElapsed] = useState(0)
  const analysisAbortRef = useRef<AbortController | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Session state. Initialise from ?session= synchronously so that the
  // chatQuery-sync effect below doesn't race and overwrite the deep-link
  // with the backend's "last active chat" session (§10 §7 round-trip).
  const initialSessionFromUrl = searchParams.get('session')
  const [activeSessionId, setActiveSessionId] = useState<string | null>(initialSessionFromUrl)
  const [viewingSessionId, setViewingSessionId] = useState<string | null>(null)
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false)
  const [showOverflowMenu, setShowOverflowMenu] = useState(false)
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false)
  const [headerTitleInput, setHeaderTitleInput] = useState('')
  const sessionInitRef = useRef(false)
  const assessmentTriggeredRef = useRef(false)

  // SSE stream state
  const streamAbortRef = useRef<AbortController | null>(null)
  // Context prefix to prepend to next message (auto-sync after apply, manual sync)
  const pendingContextRef = useRef<string | null>(null)
  const [hasPendingContext, setHasPendingContext] = useState(false)
  // Cumulative session cost tracking
  const [sessionCost, setSessionCost] = useState(0)
  const [sessionTokens, setSessionTokens] = useState({ input: 0, output: 0 })
  // Syncing state for the sync button
  const [syncing, setSyncing] = useState(false)
  // Message queue — messages typed while Claude is processing
  const [messageQueue, setMessageQueue] = useState<Array<{ id: string; text: string }>>([])
  const queueIdCounter = useRef(0)
  // Response mode: streaming (real-time text) or structured (wait for validated JSON)
  // Review sessions are always streaming — no canvas/operations.
  const [responseMode, setResponseMode] = useState<ResponseMode>(isReviewMode ? 'streaming' : 'structured')
  const [showChatSettings, setShowChatSettings] = useState(false)
  const [chatSettings, setChatSettings] = useState<ChatSurfaceSettings | null>(null)

  // ─── Data ───────────────────────────────────────────────────────────────

  // Project detail (for header, stage, pipeline status, needs_assessment)
  // Load chat settings when project is available
  useEffect(() => {
    if (!projectId) return
    getProjectChatSettings(projectId).then(setChatSettings).catch(() => {})
  }, [projectId])

  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId!),
    enabled: !!projectId,
  })
  const project = projectQuery.data?.project as any ?? null

  // Chat messages + canvas state, scoped to active session + session type
  const sessionType = isReviewMode ? reviewMode! : 'chat'
  const chatQuery = useQuery({
    queryKey: ['project-chat', projectId, activeSessionId, sessionType],
    queryFn: () => getProjectChatData(projectId!, activeSessionId, sessionType),
    enabled: !!projectId,
  })

  const messages: ProjectChatMessage[] = chatQuery.data?.messages ?? []
  const sessions: ProjectChatSession[] = chatQuery.data?.sessions ?? []
  const emptyCanvas: ProjectCanvasState = {
    sections: Object.fromEntries(CANVAS_SECTIONS.map(s => [s, []])) as any,
    actionableCount: 0, totalItems: 0, appliedItems: [],
  }
  const canvas: ProjectCanvasState = chatQuery.data?.canvas ?? emptyCanvas

  // Pipeline active check
  const pipelineActive = project?.tasks?.some((t: any) =>
    t.status === 'in_progress' || t.status === 'validating' || t.status === 'manual_in_progress'
  ) ?? false

  // ─── Session init — ensure active session on first load ─────────────────

  useEffect(() => {
    if (!projectId || sessionInitRef.current) return
    sessionInitRef.current = true
    // Deep-link: when ?session= is in the URL, activeSessionId was already
    // set from it synchronously at useState init (above). Nothing else to
    // do here — skip ensureSession so we don't clobber the deep-linked
    // session. Otherwise ensure the project has an active session and
    // select it.
    if (initialSessionFromUrl) return
    const sessionOpts = isReviewMode
      ? { sessionType: reviewMode!, taskId: reviewTaskId, title: reviewMode === 'review_task' ? 'Task Review' : 'Project Review', reviewType }
      : {}
    ensureSession(projectId, sessionOpts).then(session => {
      setActiveSessionId(session.id)
    }).catch(err => console.error('[ProjectChat] Failed to ensure session:', err))
  }, [projectId, isReviewMode, reviewMode, reviewTaskId, initialSessionFromUrl])

  // Sync activeSessionId from server response when it arrives
  useEffect(() => {
    if (chatQuery.data?.activeSessionId && !activeSessionId) {
      setActiveSessionId(chatQuery.data.activeSessionId)
    }
  }, [chatQuery.data?.activeSessionId, activeSessionId])

  // ─── Import assessment — auto-trigger analysis when needs_assessment ────

  useEffect(() => {
    if (!project || !projectId || assessmentTriggeredRef.current) return
    if (!project.needs_assessment || !project.path) return
    if (!activeSessionId) return

    assessmentTriggeredRef.current = true
    handleAnalysis('Full codebase overview — this is a newly imported project. Provide a structured assessment.', undefined, true)
  }, [project, projectId, activeSessionId])

  // ─── Analysis elapsed timer ─────────────────────────────────────────────

  useEffect(() => {
    if (!analysing) return
    setAnalysisElapsed(0)
    const interval = setInterval(() => setAnalysisElapsed(e => e + 1000), 1000)
    return () => clearInterval(interval)
  }, [analysing])

  // ─── Model selection — resolve effective model for Claude CLI ────────────

  const chatModelQuery = useQuery<ChatModelInfo>({
    queryKey: ['chat-model', projectId],
    queryFn: () => getChatModelInfo(projectId!),
    enabled: !!projectId,
  })
  const reviewModelQuery = useQuery<ReviewModelInfo>({
    queryKey: ['review-model', projectId],
    queryFn: () => getReviewModelInfo(projectId!),
    enabled: !!projectId && isReviewMode,
  })

  // Use the right model per mode: review_model in review, chat_model in chat.
  // default_model is intentionally NOT used — it's an OC Gateway fallback for
  // task runners and would leak invalid models into CLI engines.
  const storedModel = isReviewMode
    ? resolveEffectiveReviewModel(reviewModelQuery.data)
    : resolveEffectiveChatModel(chatModelQuery.data)

  // Engine selection + engine-specific model list
  const [chatEngine, setChatEngine_] = useState<string>('claude-code')
  const engineModelsQuery = useQuery<EngineModelsMap>({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })
  const chatEngineModels: EngineModel[] = engineModelsQuery.data?.[chatEngine] ?? []

  // Guard against engine/model mismatch: if the stored model isn't in the
  // current engine's list, fall back to null so the CLI uses its own default
  // rather than being handed a model name it doesn't recognise.
  const effectiveChatModel = storedModel && chatEngineModels.some(m => m.id === storedModel)
    ? storedModel
    : null

  // Load persisted engine from project
  useEffect(() => {
    if (!projectId) return
    fetch(`/api/project-chat/${projectId}/${isReviewMode ? 'review-engine' : 'chat-engine'}`)
      .then(r => r.json())
      .then(d => {
        const eng = isReviewMode ? d.review_engine : d.chat_engine
        if (eng) setChatEngine_(eng)
      })
      .catch(() => {})
  }, [projectId, isReviewMode])

  // ─── Scroll ─────────────────────────────────────────────────────────────

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, sending])

  useEffect(() => {
    if (!projectId || messages.length === 0) return
    const raf = requestAnimationFrame(() => {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'instant' })
      }, 50)
    })
    return () => cancelAnimationFrame(raf)
  }, [projectId, chatQuery.dataUpdatedAt, mobileTab])

  // ─── Flash effect ───────────────────────────────────────────────────────

  const flashSection = useCallback((sections: string[]) => {
    setFlashSections(new Set(sections))
    setTimeout(() => setFlashSections(new Set()), 1500)
    if (!isDesktop && sections.length > 0) {
      setMobileTab('canvas')
      setTimeout(() => setMobileTab('chat'), 2500)
    }
  }, [isDesktop])

  // ─── Send message via Claude CLI SSE stream ─────────────────────────────

  const sendChatMessage = useCallback(async (userText: string) => {
    if (!projectId || sending) return
    setSending(true)
    setStreamingText('')

    // Consume any pending context prefix (post-apply sync or manual sync)
    const contextPrefix = pendingContextRef.current
    pendingContextRef.current = null
    setHasPendingContext(false)

    try {
      const controller = streamChatMessage(
        projectId,
        userText,
        {
          sessionId: activeSessionId,
          model: effectiveChatModel,
          engine: chatEngine,
          contextPrefix,
          responseMode,
        },
        (event: StreamEvent) => {
          if (event.type === 'text') {
            setStreamingText(event.text)
          } else if (event.type === 'done') {
            // Update cumulative session cost
            if (event.cost) setSessionCost(prev => prev + event.cost!)
            if (event.usage) {
              const inp = event.usage.input_tokens || event.usage.inputTokens || 0
              const out = event.usage.output_tokens || event.usage.outputTokens || 0
              setSessionTokens(prev => ({ input: prev.input + inp, output: prev.output + out }))
            }

            // Flash canvas sections if operations were applied
            if (event.operations?.length > 0) {
              const affected = new Set<string>()
              for (const op of event.operations) {
                if (op.op === 'add_task') affected.add('proposed_tasks')
                else if (op.op === 'remove_task') affected.add('removals')
                else if (op.op === 'edit_task' || op.op === 'reorder') affected.add('task_changes')
                else if (op.op === 'add_decision') affected.add('decisions')
                else if (op.op === 'add_question') affected.add('questions')
                else if (op.op === 'brief_change') affected.add('brief_changes')
              }
              flashSection([...affected])
            }

            // Refresh data
            setStreamingText('')
            setSending(false)
            queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })

            // Auto-correct: if operations were rejected due to unknown task IDs, re-send with task list
            if (event.needsRetry && event.rejected?.length > 0) {
              const rejectedSummary = event.rejected.map(
                (r: { op: { op: string; task_id?: string }; reason: string }) =>
                  `${r.op.op} (task_id: ${r.op.task_id || 'none'}) — ${r.reason}`
              ).join(', ')
              getSyncContext(projectId!).then(ctx => {
                pendingContextRef.current = ctx
                setHasPendingContext(true)
                setTimeout(() => sendChatMessage(
                  `Some operations were rejected: ${rejectedSummary}. Please review the task list above and retry with correct IDs.`
                ), 200)
              }).catch(() => { /* non-critical */ })
              return
            }

            // Process queued messages
            setMessageQueue(prev => {
              if (prev.length > 0) {
                const [next, ...rest] = prev
                setTimeout(() => sendChatMessage(next.text), 100)
                return rest
              }
              return prev
            })
          } else if (event.type === 'error') {
            console.error('[ProjectChat] Stream error:', event.message)
            setStreamingText('')
            setSending(false)
            addMessage(projectId, 'assistant', `⚠️ Error: ${event.message}`, undefined, activeSessionId)
              .then(() => queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] }))
          }
        }
      )

      streamAbortRef.current = controller
    } catch (err) {
      console.error('[ProjectChat] Send failed:', err)
      setStreamingText('')
      setSending(false)
    }
  }, [projectId, sending, activeSessionId, effectiveChatModel, responseMode, flashSection, queryClient])

  const handleSend = async () => {
    if (!input.trim() || !projectId) return
    const userText = input.trim()
    setInput('')

    if (sending) {
      // Queue the message for later delivery
      const id = String(++queueIdCounter.current)
      setMessageQueue(prev => [...prev, { id, text: userText }])
      return
    }

    sendChatMessage(userText)
  }

  // ─── Sync project context (manual button) ─────────────────────────────

  const handleSyncContext = async () => {
    if (!projectId || syncing) return
    setSyncing(true)
    try {
      const context = await getSyncContext(projectId)
      pendingContextRef.current = context
      setHasPendingContext(true)
    } catch (err) {
      console.error('[ProjectChat] Sync context failed:', err)
    } finally {
      setSyncing(false)
    }
  }

  // ─── Session management ─────────────────────────────────────────────────

  /** Start a new session — archives current, creates new, resets session cost */
  const handleNewSession = async () => {
    if (!projectId || !activeSessionId || sending) return

    // Pending canvas prompt — warn if canvas has items
    if (canvas.totalItems > 0) {
      const proceed = window.confirm(
        `You have ${canvas.totalItems} pending change${canvas.totalItems > 1 ? 's' : ''} on the canvas. ` +
        `Canvas items persist across sessions. Continue to new session?`
      )
      if (!proceed) return
    }

    await archiveAndCreateNewSession()
  }

  /** Archive current session and create a new one */
  const archiveAndCreateNewSession = async () => {
    if (!projectId || !activeSessionId) return
    await updateSession(projectId, activeSessionId, { status: 'archived' })
    const newSession = await createSession(projectId)
    setActiveSessionId(newSession.id)
    setSessionCost(0)
    setSessionTokens({ input: 0, output: 0 })
    pendingContextRef.current = null
    setHasPendingContext(false)
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
  }

  /** Delete a session and all its messages */
  const handleDeleteSession = async (sessionId: string) => {
    if (!projectId) return
    try {
      await deleteSession(projectId, sessionId)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
      // If viewing the deleted session, go back to chat
      if (viewingSessionId === sessionId) setViewingSessionId(null)
    } catch (err) {
      console.error('[ProjectChat] Delete session failed:', err)
    }
  }

  /** Rename a session */
  const handleRenameSession = async (sessionId: string, title: string) => {
    if (!projectId) return
    await updateSession(projectId, sessionId, { title })
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
    queryClient.invalidateQueries({ queryKey: ['session-history', projectId, sessionId] })
  }

  /**
   * Clicking a session row in the dropdown:
   * - Active session → switch to it (setActiveSessionId).
   * - Archived session → open the read-only transcript viewer.
   * - Current session → no-op.
   */
  const handleViewSession = (sessionId: string) => {
    setShowHistoryDropdown(false)
    if (sessionId === activeSessionId) return
    const target = sessions.find(s => s.id === sessionId)
    if (target?.status === 'active') {
      setActiveSessionId(sessionId)
      return
    }
    setViewingSessionId(sessionId)
  }

  // ─── Canvas operations ──────────────────────────────────────────────────

  const handleUpdateCanvasItem = async (itemId: string, updates: any) => {
    if (!projectId) return
    await updateCanvasItemApi(projectId, itemId, updates)
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
  }

  const handleDeleteCanvasItem = async (itemId: string) => {
    if (!projectId) return
    await deleteCanvasItem(projectId, itemId)
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
  }

  const handleAddCanvasItem = async (section: ProjectChatSection, content: string) => {
    if (!projectId) return
    await addCanvasItem(projectId, { section, content })
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
  }

  // ─── Pin to canvas (right-click) ───────────────────────────────────────

  const handleContextMenu = (e: React.MouseEvent, msg: ProjectChatMessage) => {
    if (msg.role !== 'assistant') return
    e.preventDefault()
    const selectedText = window.getSelection()?.toString().trim()
    setPinMenu({
      x: e.clientX,
      y: e.clientY,
      messageId: msg.id,
      text: selectedText || msg.content,
    })
  }

  const handleManualPin = async (section: string) => {
    if (!pinMenu || !projectId) return
    await addCanvasItem(projectId, {
      section: section as ProjectChatSection,
      content: pinMenu.text.slice(0, 500),
      sourceMessageId: pinMenu.messageId,
    })
    flashSection([section as ProjectChatSection])
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
    setPinMenu(null)
  }

  // ─── Apply flow ─────────────────────────────────────────────────────────

  const handleApply = async (selectedItemIds: string[]): Promise<ApplyResult> => {
    if (!projectId) throw new Error('No project')
    const result = await applyCanvasItems(projectId, selectedItemIds)
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
    queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    queryClient.invalidateQueries({ queryKey: ['brief-versions', projectId] })
    queryClient.invalidateQueries({ queryKey: ['kanban'] })

    // Auto-sync: prepend updated task state to the next message so Claude knows what changed
    try {
      const ctx = await getPostApplyContext(projectId)
      pendingContextRef.current = ctx
      setHasPendingContext(true)
    } catch { /* non-critical */ }

    return result
  }

  // ─── Code analysis ─────────────────────────────────────────────────────

  const handleAnalysis = async (query: string, scope?: string, isImportAssessment = false) => {
    if (!projectId || analysing) return
    setAnalysing(true)
    analysisAbortRef.current = new AbortController()

    try {
      await addMessage(projectId, 'user', `Analyse: ${query}${scope ? ` (scope: ${scope})` : ''}`, undefined, activeSessionId)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })

      const result = await triggerAnalysis(projectId, query, scope)

      const costInfo = result.cost_usd != null ? ` · $${result.cost_usd.toFixed(4)}` : ''
      const cachedNote = result.cached ? ' · from cache' : ''
      const timedOutNote = result.timedOut ? ' · partial (timed out)' : ''
      const summaryLine = `Code analysis complete${cachedNote}${timedOutNote}${costInfo}`
      await addMessage(projectId, 'assistant', summaryLine, { analysisComplete: true }, activeSessionId)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })

      // Clear the needs_assessment flag if this was an import assessment
      if (isImportAssessment) {
        await clearNeedsAssessment(projectId)
        queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      }

      // Send analysis results to Claude CLI for Dex's interpretation
      setAnalysing(false)
      const contextNote = isImportAssessment
        ? "This project was just imported. Provide a structured assessment of the codebase and suggest cleanup tasks."
        : "I ran a code analysis. Here are the results — interpret them and suggest any actions:"
      sendChatMessage(`${contextNote}\n\n${result.result}`)
    } catch (err) {
      console.error('[ProjectChat] Analysis failed:', err)
      if (projectId) {
        await addMessage(projectId, 'assistant', `Analysis error: ${(err as Error).message}`, undefined, activeSessionId)
        queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
      }
      setAnalysing(false)
    } finally {
      analysisAbortRef.current = null
    }
  }

  const handleStopAnalysis = () => {
    analysisAbortRef.current?.abort()
    setAnalysing(false)
  }

  // ─── Message rendering ──────────────────────────────────────────────────

  const CONTEXT_RULE_LABELS: Record<number, { label: string; color: string }> = {
    1: { label: 'Full context', color: 'text-accent-cyan/60' },
    2: { label: 'Gap line', color: 'text-text-tertiary/40' },
    3: { label: 'Canvas refresh', color: 'text-accent-amber/60' },
    4: { label: 'Re-injected (time gap)', color: 'text-accent-cyan/60' },
    5: { label: 'Periodic reminder', color: 'text-accent-purple/60' },
  }

  const renderMessage = (msg: ProjectChatMessage) => {
    const isUser = msg.role === 'user'
    const meta = msg.meta_json ? (() => { try { return JSON.parse(msg.meta_json!) } catch { return null } })() : null
    const hasOperations = meta?.operations?.length > 0
    const costStr = formatCost(meta?.cost)
    const tokenStr = formatTokens(meta?.usage)

    return (
      <div
        key={msg.id}
        className={cn('flex', isUser ? 'justify-end' : 'justify-start')}
        onContextMenu={(e) => handleContextMenu(e, msg)}
      >
        <div
          className={cn(
            'max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed',
            isUser
              ? 'bg-accent-cyan/10 border border-accent-cyan/20 text-text-primary'
              : 'bg-bg-tertiary border border-border text-text-primary'
          )}
        >
          {isUser ? (
            <div className="whitespace-pre-wrap break-words">{msg.content}</div>
          ) : (
            <AssistantMarkdown text={msg.content} variant="secondary" />
          )}
          {hasOperations && (
            <div className="flex items-center gap-1 mt-2 pt-2 border-t border-border/50 text-[10px] text-accent-cyan">
              <Pin className="w-3 h-3" />
              <span>{meta.operations.length} operation{meta.operations.length > 1 ? 's' : ''} → canvas</span>
            </div>
          )}
          {!isUser && (tokenStr || costStr) && (
            <div className="flex items-center gap-2 mt-1 text-[10px] text-text-tertiary/50">
              {tokenStr && <span>{tokenStr}</span>}
              {costStr && <span>{costStr}</span>}
            </div>
          )}
          {!isUser && meta?.contextRule && (
            <div className="flex items-center gap-1 mt-1 text-[10px]">
              <span className={CONTEXT_RULE_LABELS[meta.contextRule]?.color || 'text-text-tertiary/40'}>
                R{meta.contextRule}: {CONTEXT_RULE_LABELS[meta.contextRule]?.label || 'Unknown'}
              </span>
            </div>
          )}
          {!isUser && (
            <div className="mt-0.5 text-[10px] text-text-tertiary/30">
              Right-click to pin to canvas
            </div>
          )}
        </div>
      </div>
    )
  }

  // ─── Stage badge info ───────────────────────────────────────────────────

  const stageEmojis: Record<string, string> = {
    idea: '💡', brief: '📋', spec: '📐', design: '🎨', build: '🔨',
    test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈',
  }

  // ─── Session title for display ──────────────────────────────────────────

  const currentSession = sessions.find(s => s.id === activeSessionId)
  const sessionTitle = currentSession?.title

  // ─── Render ─────────────────────────────────────────────────────────────

  // If viewing a session transcript, show read-only viewer
  if (viewingSessionId && projectId) {
    return (
      <div className="flex flex-col h-full">
        <SessionTranscriptViewer
          projectId={projectId}
          sessionId={viewingSessionId}
          onBack={() => setViewingSessionId(null)}
          onDelete={async () => { await handleDeleteSession(viewingSessionId); setViewingSessionId(null) }}
          onRenameSession={(title) => handleRenameSession(viewingSessionId, title)}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      {/* Pin context menu */}
      {pinMenu && (
        <PinToCanvasMenu x={pinMenu.x} y={pinMenu.y} sections={CANVAS_SECTIONS} labels={SECTION_LABELS} onPin={handleManualPin} onClose={() => setPinMenu(null)} />
      )}

      {/* Apply review dialog */}
      <ApplyReviewDialog
        open={showApplyDialog}
        onClose={() => setShowApplyDialog(false)}
        canvas={canvas}
        pipelineActive={pipelineActive}
        currentStage={project?.stage || 'build'}
        onApply={handleApply}
      />

      {/* Chat settings dialog */}
      {projectId && (
        <ChatSettingsDialog
          open={showChatSettings}
          onClose={() => setShowChatSettings(false)}
          settings={chatSettings}
          onSave={async (updates) => {
            const result = await updateProjectChatSettings(projectId, updates)
            setChatSettings(result)
          }}
        />
      )}

      {/* Top bar */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-bg-secondary shrink-0">
        <button
          onClick={() => navigate(`/projects/${projectId}`)}
          className="text-text-tertiary hover:text-text-primary p-1"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-semibold text-text-primary truncate">
            {project?.name ?? 'Loading...'}
          </h2>
          {editingHeaderTitle ? (
            <div className="flex items-center gap-1 mt-0.5">
              <input
                type="text"
                value={headerTitleInput}
                onChange={e => setHeaderTitleInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    const trimmed = headerTitleInput.trim()
                    if (trimmed && activeSessionId) handleRenameSession(activeSessionId, trimmed)
                    setEditingHeaderTitle(false)
                  }
                  if (e.key === 'Escape') setEditingHeaderTitle(false)
                }}
                className="bg-bg-tertiary border border-accent-cyan/50 rounded px-1.5 py-0 text-[10px] text-text-primary focus:border-accent-cyan focus:outline-none w-40"
                autoFocus
              />
              <button
                onClick={() => {
                  const trimmed = headerTitleInput.trim()
                  if (trimmed && activeSessionId) handleRenameSession(activeSessionId, trimmed)
                  setEditingHeaderTitle(false)
                }}
                className="text-accent-cyan p-0.5"
              >
                <Check className="w-3 h-3" />
              </button>
              <button onClick={() => setEditingHeaderTitle(false)} className="text-text-tertiary p-0.5">
                <XIcon className="w-3 h-3" />
              </button>
            </div>
          ) : sessionTitle ? (
            <button
              onClick={() => { setHeaderTitleInput(sessionTitle); setEditingHeaderTitle(true) }}
              className="text-[10px] text-text-tertiary truncate hover:text-accent-cyan transition-colors block text-left"
              title="Click to rename session"
            >
              {sessionTitle}
            </button>
          ) : null}
        </div>
        {project?.stage && (
          <Badge variant="cyan" dot>
            {stageEmojis[project.stage] || '📁'} {project.stage}
          </Badge>
        )}

        {/* Session cost display */}
        {sessionCost > 0 && (
          <span className="text-[10px] text-text-tertiary hidden sm:inline" title="Cumulative session cost">
            {formatCost(sessionCost)} · {sessionTokens.input.toLocaleString()}↑ {sessionTokens.output.toLocaleString()}↓
          </span>
        )}

        {/* Context sync indicator */}
        {hasPendingContext && (
          <span className="text-[10px] text-accent-cyan" title="Context will be included in next message">
            synced
          </span>
        )}

        {/* Engine + model + mode selectors */}
        {isDesktop && (
          <div className="flex items-center gap-1.5">
            <select
              value={chatEngine}
              onChange={async (e) => {
                if (!projectId) return
                const eng = e.target.value
                setChatEngine_(eng)
                const endpoint = isReviewMode ? 'review-engine' : 'chat-engine'
                const bodyKey = isReviewMode ? 'review_engine' : 'chat_engine'
                await fetch(`/api/project-chat/${projectId}/${endpoint}`, {
                  method: 'PUT', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ [bodyKey]: eng }),
                })
              }}
              className="text-[10px] bg-bg-primary border border-border rounded px-1.5 py-0.5 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30 max-w-[100px]"
              title="CLI engine"
            >
              <option value="claude-code">Claude Code</option>
              <option value="codex">Codex CLI</option>
              <option value="cursor">Cursor CLI</option>
            </select>
            <select
              value={effectiveChatModel || ''}
              onChange={async (e) => {
                if (!projectId) return
                const val = e.target.value || null
                // Write to review_model in review mode, chat_model otherwise —
                // previously always wrote to chat_model regardless of mode.
                if (isReviewMode) {
                  await setReviewModel(projectId, val)
                  queryClient.invalidateQueries({ queryKey: ['review-model', projectId] })
                } else {
                  await setChatModel(projectId, val)
                  queryClient.invalidateQueries({ queryKey: ['chat-model', projectId] })
                }
              }}
              className="text-[10px] bg-bg-primary border border-border rounded px-1.5 py-0.5 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30 max-w-[110px]"
              title={isReviewMode ? 'Model for review sessions' : 'Model for chat sessions'}
            >
              <option value="">Default model</option>
              {chatEngineModels.map(m => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
            {isReviewMode ? (
              <select
                value={reviewType}
                onChange={(e) => setReviewType(e.target.value)}
                className="text-[10px] bg-bg-primary border border-border rounded px-1.5 py-0.5 text-accent-amber cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-amber/30 max-w-[130px]"
                title="Review type"
              >
                <option value="execution">Task Execution</option>
                <option value="code">Code Quality</option>
                <option value="workflow">Workflow Rules</option>
                <option value="full">Full Review</option>
              </select>
            ) : (
              <select
                value={responseMode}
                onChange={(e) => setResponseMode(e.target.value as ResponseMode)}
                className="text-[10px] bg-bg-primary border border-border rounded px-1.5 py-0.5 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30 max-w-[100px]"
                title="Response mode: streaming shows text in real-time; structured waits for validated JSON output"
              >
                <option value="streaming">Stream</option>
                <option value="structured">Structured</option>
              </select>
            )}
          </div>
        )}

        {/* Settings cog */}
        {projectId && (
          <button
            type="button"
            onClick={() => setShowChatSettings(true)}
            className="p-1.5 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
            title="Chat context settings"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Desktop session controls */}
        {isDesktop && (
          <div className="flex items-center gap-1">
            <button
              onClick={handleSyncContext}
              className={cn(
                'text-text-tertiary hover:text-text-primary p-1.5 rounded hover:bg-bg-hover transition-colors',
                syncing && 'animate-spin'
              )}
              title="Sync project context — remind Claude of current state"
              disabled={syncing}
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleNewSession}
              className="text-text-tertiary hover:text-text-primary p-1.5 rounded hover:bg-bg-hover transition-colors"
              title="New Session"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <div className="relative">
              <button
                onClick={() => setShowHistoryDropdown(!showHistoryDropdown)}
                className="text-text-tertiary hover:text-text-primary p-1.5 rounded hover:bg-bg-hover transition-colors"
                title="Session History"
              >
                <History className="w-3.5 h-3.5" />
              </button>
              {showHistoryDropdown && projectId && (
                <SessionHistoryDropdown
                  sessions={sessions}
                  activeSessionId={activeSessionId}
                  projectId={projectId}
                  onViewSession={handleViewSession}
                  onDeleteSession={handleDeleteSession}
                  onClose={() => setShowHistoryDropdown(false)}
                />
              )}
            </div>
          </div>
        )}

        {/* Mobile overflow menu */}
        {!isDesktop && (
          <div className="relative">
            <button
              onClick={() => setShowOverflowMenu(!showOverflowMenu)}
              className="text-text-tertiary hover:text-text-primary p-1.5"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {showOverflowMenu && (
              <OverflowMenu
                onNewSession={handleNewSession}
                onShowHistory={() => setShowHistoryDropdown(true)}
                onAnalyse={() => handleAnalysis('Full codebase overview')}
                hasPath={!!project?.path}
                onClose={() => setShowOverflowMenu(false)}
              />
            )}
            {showHistoryDropdown && projectId && (
              <SessionHistoryDropdown
                sessions={sessions}
                activeSessionId={activeSessionId}
                projectId={projectId}
                onViewSession={handleViewSession}
                onDeleteSession={handleDeleteSession}
                onClose={() => setShowHistoryDropdown(false)}
              />
            )}
          </div>
        )}
      </div>

      {/* Mobile tab bar */}
      {!isDesktop && (
        <div className="flex border-b border-border bg-bg-secondary shrink-0">
          <button
            onClick={() => setMobileTab('chat')}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors',
              mobileTab === 'chat' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
            )}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Chat
          </button>
          {!isReviewMode && <button
            onClick={() => setMobileTab('canvas')}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors relative',
              mobileTab === 'canvas' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
            )}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Canvas
            {canvas.actionableCount > 0 && (
              <span className="text-[10px] bg-accent-cyan/10 text-accent-cyan px-1.5 rounded-full">
                {canvas.actionableCount}
              </span>
            )}
          </button>}
        </div>
      )}

      {/* Content */}
      {isDesktop ? (
        /* Desktop: split panel — chat 60%, canvas 40% */
        <div className="flex flex-1 overflow-hidden">
          {/* Left: Chat */}
          <div className="flex flex-col flex-1 min-w-0 min-h-0 border-r border-border overflow-hidden" style={{ flex: isReviewMode ? '1 1 0' : '6 1 0' }}>
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
              {messages.length === 0 && (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="w-12 h-12 rounded-full bg-accent-cyan/10 flex items-center justify-center mb-4">
                    <MessageSquare className="w-6 h-6 text-accent-cyan" />
                  </div>
                  <p className="text-text-secondary text-sm font-medium">
                    {isReviewMode ? (reviewMode === 'review_task' ? 'Task Review' : 'Project Review') : 'Project Chat'}
                  </p>
                  <p className="text-text-tertiary text-xs mt-1 max-w-xs">
                    {isReviewMode
                      ? 'Ask Dex to review what happened. He can read session transcripts, check deliverables, and suggest fixes to playbooks and prompts.'
                      : 'Start a conversation about this project. Dex has context on the brief, tasks, and current progress.'}
                  </p>
                </div>
              )}
              {messages.map(renderMessage)}
              {analysing && (
                <AnalysisProgressCard elapsed={analysisElapsed} onStop={handleStopAnalysis} />
              )}
              {sending && !analysing && (
                <div className="flex justify-start">
                  <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3 max-w-[85%]">
                    {streamingText ? (
                      <AssistantMarkdown text={streamingText} variant="secondary" />
                    ) : (
                      <div className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                        <span className="text-xs text-text-tertiary">Dex is thinking...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {/* Message queue display */}
              {messageQueue.length > 0 && (
                <div className="space-y-1.5">
                  {messageQueue.map(q => (
                    <div key={q.id} className="flex justify-end items-center gap-1">
                      <div className="max-w-[85%] rounded-xl px-4 py-2 text-sm bg-accent-cyan/5 border border-accent-cyan/10 text-text-tertiary opacity-60">
                        <div className="whitespace-pre-wrap break-words">{q.text}</div>
                      </div>
                      <button
                        onClick={() => setMessageQueue(prev => prev.filter(m => m.id !== q.id))}
                        className="text-text-tertiary hover:text-accent-red p-0.5 shrink-0"
                        title="Remove queued message"
                      >
                        <XIcon className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  <div className="text-[10px] text-text-tertiary text-center">Queued — will send when Dex finishes</div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
            <ChatInputBar
              value={input}
              onChange={setInput}
              onSend={handleSend}
              disabled={!project?.path}
              sending={sending}
              placeholder={project?.path ? 'Message Dex about this project…' : 'Set project path to enable chat'}
            />
          </div>

          {/* Right: Canvas (hidden in review mode) */}
          {!isReviewMode && (
            <div className="shrink-0 bg-bg-primary flex flex-col min-h-0 overflow-hidden" style={{ flex: '4 1 0' }}>
              <ProjectChatCanvas
                canvas={canvas}
                onUpdateItem={handleUpdateCanvasItem}
                onDeleteItem={handleDeleteCanvasItem}
                onAddItem={handleAddCanvasItem}
                onReviewApply={() => setShowApplyDialog(true)}
                flashSections={flashSections}
              />
            </div>
          )}
        </div>
      ) : (
        /* Mobile: tabbed */
        <div className="flex flex-col flex-1 overflow-hidden">
          {mobileTab === 'chat' ? (
            <>
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                {messages.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="w-12 h-12 rounded-full bg-accent-cyan/10 flex items-center justify-center mb-3">
                      <MessageSquare className="w-6 h-6 text-accent-cyan" />
                    </div>
                    <p className="text-text-secondary text-sm">Chat with Dex about this project</p>
                  </div>
                )}
                {messages.map(renderMessage)}
                {analysing && (
                  <AnalysisProgressCard elapsed={analysisElapsed} onStop={handleStopAnalysis} />
                )}
                {sending && !analysing && (
                  <div className="flex justify-start">
                    <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3 max-w-[85%]">
                      {streamingText ? (
                        <AssistantMarkdown text={streamingText} variant="secondary" />
                      ) : (
                        <div className="flex items-center gap-2">
                          <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                          <span className="text-xs text-text-tertiary">Thinking...</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
              <ChatInputBar
                value={input}
                onChange={setInput}
                onSend={handleSend}
                disabled={!project?.path}
                sending={sending}
                placeholder={project?.path ? 'Message Dex…' : 'Set project path'}
              />
            </>
          ) : (
            <div className="flex-1 overflow-hidden">
              <ProjectChatCanvas
                canvas={canvas}
                onUpdateItem={handleUpdateCanvasItem}
                onDeleteItem={handleDeleteCanvasItem}
                onAddItem={handleAddCanvasItem}
                onReviewApply={() => setShowApplyDialog(true)}
                flashSections={flashSections}
                compact
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
