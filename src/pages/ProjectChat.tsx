/**
 * Project Chat page — split-panel (chat left, canvas right) for directing project changes.
 * Follows the same architecture as IdeasLab.tsx: browser-direct gateway, no server proxy.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, MessageSquare, LayoutGrid, Pin, Search, X as XIcon } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { ProjectChatCanvas } from '@/components/project/ProjectChatCanvas'
import { ApplyReviewDialog } from '@/components/project/ApplyReviewDialog'
import { ChatInputBar } from '@/components/chat/ChatInputBar'
import {
  getProjectChatData, addMessage, getPromptState, parseExtractions,
  addCanvasItem, updateCanvasItem as updateCanvasItemApi, deleteCanvasItem,
  applyCanvasItems, triggerAnalysis, getChatModelInfo, resolveEffectiveChatModel,
  CANVAS_SECTIONS, SECTION_LABELS,
} from '@/services/ProjectChatService'
import type { ChatModelInfo } from '@/services/ProjectChatService'
import type { ProjectCanvasState, ProjectChatSection, ProjectChatExtraction, ProjectChatMessage, ApplyResult } from '@/services/ProjectChatService'
import { getProjectDetail } from '@/services/ProjectService'
import { sendMessage, getChatHistory } from '@/services/ChatService'
import { patchSession } from '@/services/SessionService'
import { gateway } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { renderAssistantMarkdown } from '@/ui/markdown'

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Extract assistant text from a gateway chat event's payload.message */
function extractTextFromEventMessage(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null
  const msg = message as any
  if (Array.isArray(msg.content)) {
    const parts = msg.content
      .filter((b: any) => b.type === 'text' && b.text)
      .map((b: any) => b.text)
    if (parts.length > 0) return parts.join('\n')
  }
  if (typeof msg.text === 'string' && msg.text.trim()) return msg.text
  if (typeof msg.content === 'string' && msg.content.trim()) return msg.content
  return null
}

/** Find a canvas item matching the extraction content for update/remove actions */
function findCanvasMatch(
  sectionItems: { id: string; content: string }[],
  section: ProjectChatSection,
  content: string,
) {
  // For proposed_tasks, match by parsed title (content is JSON)
  if (section === 'proposed_tasks') {
    try {
      const extTitle = JSON.parse(content).title?.toLowerCase()
      if (extTitle) {
        return sectionItems.find((i) => {
          try { return JSON.parse(i.content).title?.toLowerCase() === extTitle }
          catch { return false }
        })
      }
    } catch { /* fall through to prefix match */ }
  }
  // Default: prefix match on first 40 chars (handles plain-text sections)
  const prefix = content.slice(0, 40).toLowerCase()
  return sectionItems.find((i) => i.content.slice(0, 40).toLowerCase() === prefix)
}

/** Apply parsed extractions to canvas via REST */
async function applyExtractionsToCanvas(
  projectId: string,
  extractions: ProjectChatExtraction[],
  canvas: ProjectCanvasState,
  msgId: string,
) {
  const affected: string[] = []

  for (const ext of extractions) {
    try {
      if (ext.action === 'add') {
        await addCanvasItem(projectId, {
          section: ext.section,
          content: ext.content,
          sourceMessageId: msgId,
        })
        affected.push(ext.section)
      } else if (ext.action === 'update') {
        const sectionItems = canvas.sections[ext.section] || []
        const match = findCanvasMatch(sectionItems, ext.section, ext.content)
        if (match) {
          await updateCanvasItemApi(projectId, match.id, { content: ext.content })
          affected.push(ext.section)
        } else {
          // Fallback: add as new item
          await addCanvasItem(projectId, {
            section: ext.section,
            content: ext.content,
            sourceMessageId: msgId,
          })
          affected.push(ext.section)
        }
      } else if (ext.action === 'remove') {
        const sectionItems = canvas.sections[ext.section] || []
        const match = findCanvasMatch(sectionItems, ext.section, ext.content)
        if (match) {
          await deleteCanvasItem(projectId, match.id)
          affected.push(ext.section)
        }
      }
    } catch (err) {
      console.warn('[ProjectChat] Failed to apply extraction:', err)
    }
  }

  return [...new Set(affected)]
}

// ─── Pin to Canvas context menu ─────────────────────────────────────────────

function PinToCanvasMenu({
  x, y, onPin, onClose,
}: {
  x: number; y: number
  onPin: (section: ProjectChatSection) => void
  onClose: () => void
}) {
  useEffect(() => {
    const handler = () => onClose()
    document.addEventListener('click', handler)
    return () => document.removeEventListener('click', handler)
  }, [onClose])

  return (
    <div
      className="fixed z-50 bg-bg-secondary border border-border rounded-lg shadow-lg py-1 w-48"
      style={{ left: x, top: y }}
    >
      <div className="px-3 py-1.5 text-[10px] text-text-tertiary font-medium uppercase tracking-wider">
        Pin to Canvas
      </div>
      {CANVAS_SECTIONS.map((section) => (
        <button
          key={section}
          onClick={() => onPin(section)}
          className="w-full px-3 py-1.5 text-xs text-text-primary hover:bg-bg-hover text-left"
        >
          {SECTION_LABELS[section]}
        </button>
      ))}
    </div>
  )
}

// ─── Analysis Progress Card ──────────────────────────────────────────────────

/** Inline progress card shown while code analysis is running */
function AnalysisProgressCard({
  elapsed, onStop,
}: {
  elapsed: number; onStop: () => void
}) {
  return (
    <div className="flex justify-start">
      <div className="bg-bg-tertiary border border-accent-cyan/20 rounded-xl px-4 py-3 max-w-[85%]">
        <div className="flex items-center gap-2 mb-1.5">
          <Search className="w-3.5 h-3.5 text-accent-cyan animate-pulse" />
          <span className="text-xs font-medium text-text-primary">Analysing codebase...</span>
          <span className="text-[10px] text-text-tertiary">({Math.round(elapsed / 1000)}s)</span>
        </div>
        <button
          onClick={onStop}
          className="text-[10px] text-text-tertiary hover:text-accent-red transition-colors flex items-center gap-1"
        >
          <XIcon className="w-3 h-3" /> Stop
        </button>
      </div>
    </div>
  )
}

// ─── Main page component ────────────────────────────────────────────────────

export default function ProjectChat() {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()
  const isConnected = useGatewayStatus()

  // ─── State ──────────────────────────────────────────────────────────────

  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [mobileTab, setMobileTab] = useState<'chat' | 'canvas'>('chat')
  const [flashSections, setFlashSections] = useState<Set<string>>(new Set())
  const [showApplyDialog, setShowApplyDialog] = useState(false)
  const [pinMenu, setPinMenu] = useState<{ x: number; y: number; messageId: string; text: string } | null>(null)
  const [analysing, setAnalysing] = useState(false)
  const [analysisElapsed, setAnalysisElapsed] = useState(0)
  const analysisAbortRef = useRef<AbortController | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // ─── Data ───────────────────────────────────────────────────────────────

  // Project detail (for header, stage, pipeline status)
  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId!),
    enabled: !!projectId,
  })
  const project = projectQuery.data?.project as any ?? null

  // Chat messages + canvas state
  const chatQuery = useQuery({
    queryKey: ['project-chat', projectId],
    queryFn: () => getProjectChatData(projectId!),
    enabled: !!projectId,
  })

  const messages: ProjectChatMessage[] = chatQuery.data?.messages ?? []
  const emptyCanvas: ProjectCanvasState = {
    sections: Object.fromEntries(CANVAS_SECTIONS.map(s => [s, []])) as any,
    actionableCount: 0, totalItems: 0,
  }
  const canvas: ProjectCanvasState = chatQuery.data?.canvas ?? emptyCanvas

  // Pipeline active check — matches server-side getActiveTask() statuses
  const pipelineActive = project?.tasks?.some((t: any) =>
    t.status === 'in_progress' || t.status === 'validating' || t.status === 'manual_in_progress'
  ) ?? false

  // ─── Draft persistence ──────────────────────────────────────────────────

  useEffect(() => {
    if (!projectId) return
    fetch(`/api/chat-draft/project-chat:${projectId}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.draft) setInput(d.draft) })
      .catch(() => {})
  }, [projectId])

  // Debounced draft save (500ms) — always PUT, server upserts or clears if empty
  useEffect(() => {
    if (!projectId) return
    const timer = setTimeout(() => {
      fetch(`/api/chat-draft/project-chat:${projectId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft: input }),
      }).catch(() => {})
    }, 500)
    return () => clearTimeout(timer)
  }, [input, projectId])

  // ─── Analysis elapsed timer ─────────────────────────────────────────────

  useEffect(() => {
    if (!analysing) return
    setAnalysisElapsed(0)
    const interval = setInterval(() => setAnalysisElapsed(e => e + 1000), 1000)
    return () => clearInterval(interval)
  }, [analysing])

  // ─── Model selection — resolve effective model for gateway sends ─────────

  const chatModelQuery = useQuery<ChatModelInfo>({
    queryKey: ['chat-model', projectId],
    queryFn: () => getChatModelInfo(projectId!),
    enabled: !!projectId,
  })

  // Resolve: chat_model -> default_model -> null (gateway default)
  const effectiveChatModel = resolveEffectiveChatModel(chatModelQuery.data)

  // Patch session model before sending — ensures gateway uses the right model
  const ensureSessionModel = useCallback(async () => {
    if (!projectId || !effectiveChatModel) return
    const sessionKey = `project-chat:${projectId}`
    await patchSession(sessionKey, { model: effectiveChatModel })
  }, [projectId, effectiveChatModel])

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

  // ─── Gateway event subscription ─────────────────────────────────────────

  const currentRunIdRef = useRef<string>('')
  const projectIdRef = useRef<string | undefined>(undefined)
  projectIdRef.current = projectId

  // Stable ref for flashSection to avoid re-subscribing on every isDesktop change
  const flashSectionRef = useRef(flashSection)
  flashSectionRef.current = flashSection

  useEffect(() => {
    const unsubscribe = gateway.onEvent(async (ev: any) => {
      if (ev.event !== 'chat' || !ev.payload) return
      const payload = ev.payload as { runId?: string; sessionKey?: string; state?: string; errorMessage?: string }
      const done = payload.state === 'final' || payload.state === 'aborted' || payload.state === 'error'
      if (!done) return
      if (payload.runId !== currentRunIdRef.current) return

      const pid = projectIdRef.current
      currentRunIdRef.current = ''
      setSending(false)

      if (payload.state === 'error') {
        const errMsg = payload.errorMessage || 'Agent encountered an error'
        console.error('[ProjectChat] Run error:', errMsg)
        if (pid) {
          await addMessage(pid, 'assistant', `⚠️ Error: ${errMsg}`)
          queryClient.invalidateQueries({ queryKey: ['project-chat', pid] })
        }
        return
      }

      if (payload.state === 'aborted') return

      // state === 'final'
      if (!pid) return
      try {
        let assistantText = extractTextFromEventMessage((payload as any).message) || ''

        // Fallback: fetch from chat history
        if (!assistantText && payload.sessionKey) {
          const { messages: history } = await getChatHistory(payload.sessionKey, 50)
          for (let i = history.length - 1; i >= 0; i--) {
            if (history[i].role === 'assistant') {
              const text = extractTextFromEventMessage(history[i])
              if (text) { assistantText = text; break }
            }
          }
        }

        if (!assistantText) return

        // Parse extractions server-side
        const { displayText, extractions } = await parseExtractions(assistantText)
        const savedMsg = await addMessage(pid, 'assistant', displayText, {
          extractions: extractions.length > 0 ? extractions : undefined,
        })

        // Apply extractions to canvas — read latest canvas from query cache to avoid stale closure
        if (extractions.length > 0) {
          const emptyFallback: ProjectCanvasState = {
            sections: Object.fromEntries(CANVAS_SECTIONS.map(s => [s, []])) as any,
            actionableCount: 0, totalItems: 0,
          }
          const currentCanvas = queryClient.getQueryData<any>(['project-chat', pid])?.canvas ?? emptyFallback
          const affected = await applyExtractionsToCanvas(pid, extractions, currentCanvas, savedMsg.id)
          flashSectionRef.current(affected)
        }

        queryClient.invalidateQueries({ queryKey: ['project-chat', pid] })
      } catch (err) {
        console.error('[ProjectChat] Failed to process response:', err)
      }
    })
    return unsubscribe
  }, [queryClient])

  // ─── Send message ───────────────────────────────────────────────────────

  const handleSend = async () => {
    if (!input.trim() || !projectId || sending || !isConnected) return
    const userText = input.trim()
    setInput('')
    setSending(true)

    try {
      // Persist user message first
      await addMessage(projectId, 'user', userText)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })

      // Ensure gateway session uses the correct model before sending
      await ensureSessionModel()

      // Get system prompt with project context
      const { systemPrompt } = await getPromptState(projectId)
      const sessionKey = `project-chat:${projectId}`
      const fullMessage = `${systemPrompt}\n\n---\n\nCEO:\n${userText}`

      // Send to gateway
      const { runId, error } = await sendMessage(sessionKey, fullMessage)
      if (error) throw new Error(error.message)

      currentRunIdRef.current = runId
    } catch (err) {
      console.error('[ProjectChat] Send failed:', err)
      await addMessage(projectId, 'assistant', `⚠️ Error: ${(err as Error).message}`)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
      setSending(false)
    }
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

  const handleManualPin = async (section: ProjectChatSection) => {
    if (!pinMenu || !projectId) return
    await addCanvasItem(projectId, {
      section,
      content: pinMenu.text.slice(0, 500),
      sourceMessageId: pinMenu.messageId,
    })
    flashSection([section])
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
    setPinMenu(null)
  }

  // ─── Apply flow ─────────────────────────────────────────────────────────

  const handleApply = async (selectedItemIds: string[]): Promise<ApplyResult> => {
    if (!projectId) throw new Error('No project')
    const result = await applyCanvasItems(projectId, selectedItemIds)
    // Invalidate everything relevant — including brief versions for the stage viewer
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
    queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    queryClient.invalidateQueries({ queryKey: ['brief-versions', projectId] })
    queryClient.invalidateQueries({ queryKey: ['kanban'] })
    return result
  }

  // ─── Code analysis ─────────────────────────────────────────────────────

  const handleAnalysis = async (query: string, scope?: string) => {
    if (!projectId || analysing) return
    setAnalysing(true)
    analysisAbortRef.current = new AbortController()

    try {
      // Store a user message indicating the analysis request
      await addMessage(projectId, 'user', `Analyse: ${query}${scope ? ` (scope: ${scope})` : ''}`)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })

      const result = await triggerAnalysis(projectId, query, scope)

      // Build summary line for the completed analysis (collapses from progress card)
      const costInfo = result.cost_usd != null ? ` · $${result.cost_usd.toFixed(4)}` : ''
      const cachedNote = result.cached ? ' · from cache' : ''
      const timedOutNote = result.timedOut ? ' · partial (timed out)' : ''
      const summaryLine = `Code analysis complete${cachedNote}${timedOutNote}${costInfo}`
      await addMessage(projectId, 'assistant', summaryLine, { analysisComplete: true })
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })

      // Inject analysis results as context for Dex's interpretation
      setAnalysing(false)
      await ensureSessionModel()
      const { systemPrompt } = await getPromptState(projectId)
      const sessionKey = `project-chat:${projectId}`
      const fullMessage = `${systemPrompt}\n\n---\n\nCEO:\nI ran a code analysis. Here are the results — interpret them and suggest any actions:\n\n${result.result}`
      const { runId, error } = await sendMessage(sessionKey, fullMessage)
      if (error) throw new Error(error.message)
      setSending(true)
      currentRunIdRef.current = runId
    } catch (err) {
      console.error('[ProjectChat] Analysis failed:', err)
      if (projectId) {
        await addMessage(projectId, 'assistant', `Analysis error: ${(err as Error).message}`)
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

  const renderMessage = (msg: ProjectChatMessage) => {
    const isUser = msg.role === 'user'
    const meta = msg.meta_json ? JSON.parse(msg.meta_json) : null
    const hasExtractions = meta?.extractions?.length > 0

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
            <div
              className="chat-assistant-content text-sm leading-[1.35] whitespace-normal break-words
                [&_strong]:font-bold [&_em]:italic
                [&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-3 [&_ol+p]:mt-3 [&_p+p]:mt-3
                [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5
                [&_li]:mt-1
                [&_code]:font-mono [&_code]:text-[0.78rem]
                [&_code]:inline-flex [&_code]:items-center
                [&_code]:px-2 [&_code]:py-0.5 [&_code]:rounded-md
                [&_code]:bg-bg-secondary [&_code]:text-text-primary [&_code]:border [&_code]:border-border
                [&_pre]:bg-bg-secondary [&_pre]:rounded-md [&_pre]:p-3
                [&_pre_code]:text-xs
                [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-sm [&_h3]:font-semibold
                [&_blockquote]:border-l-2 [&_blockquote]:border-accent-cyan/40 [&_blockquote]:pl-3 [&_blockquote]:text-text-secondary"
              dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(msg.content) }}
            />
          )}
          {hasExtractions && (
            <div className="flex items-center gap-1 mt-2 pt-2 border-t border-border/50 text-[10px] text-accent-cyan">
              <Pin className="w-3 h-3" />
              <span>{meta.extractions.length} item{meta.extractions.length > 1 ? 's' : ''} captured to canvas</span>
            </div>
          )}
          {!isUser && (
            <div className="mt-1 text-[10px] text-text-tertiary/40">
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

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full">
      {/* Pin context menu */}
      {pinMenu && (
        <PinToCanvasMenu x={pinMenu.x} y={pinMenu.y} onPin={handleManualPin} onClose={() => setPinMenu(null)} />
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

      {/* Top bar */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-bg-secondary shrink-0">
        <button
          onClick={() => navigate(`/projects/${projectId}`)}
          className="text-text-tertiary hover:text-text-primary p-1"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <h2 className="text-sm font-semibold text-text-primary truncate flex-1">
          {project?.name ?? 'Loading...'}
        </h2>
        {project?.stage && (
          <Badge variant="cyan" dot>
            {stageEmojis[project.stage] || '📁'} {project.stage}
          </Badge>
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
          <button
            onClick={() => setMobileTab('canvas')}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors relative',
              mobileTab === 'canvas' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
            )}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Canvas
            {canvas.totalItems > 0 && (
              <span className="text-[10px] bg-accent-cyan/10 text-accent-cyan px-1.5 rounded-full">
                {canvas.totalItems}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Content */}
      {isDesktop ? (
        /* Desktop: split panel — chat 60%, canvas 40% */
        <div className="flex flex-1 overflow-hidden">
          {/* Left: Chat */}
          <div className="flex flex-col flex-1 min-w-0 border-r border-border" style={{ flex: '6 1 0' }}>
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
              {messages.length === 0 && (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="w-12 h-12 rounded-full bg-accent-cyan/10 flex items-center justify-center mb-4">
                    <MessageSquare className="w-6 h-6 text-accent-cyan" />
                  </div>
                  <p className="text-text-secondary text-sm font-medium">Project Chat</p>
                  <p className="text-text-tertiary text-xs mt-1 max-w-xs">
                    Start a conversation about this project. Dex has context on the brief, tasks, and current progress.
                  </p>
                </div>
              )}
              {messages.map(renderMessage)}
              {analysing && (
                <AnalysisProgressCard elapsed={analysisElapsed} onStop={handleStopAnalysis} />
              )}
              {sending && !analysing && (
                <div className="flex justify-start">
                  <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                    <span className="text-xs text-text-tertiary">Dex is thinking...</span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
            <ChatInputBar
              value={input}
              onChange={setInput}
              onSend={handleSend}
              disabled={!isConnected || sending}
              sending={sending}
              placeholder={isConnected ? 'Message Dex about this project…' : 'Connect to gateway to chat…'}
            />
          </div>

          {/* Right: Canvas */}
          <div className="shrink-0 bg-bg-primary flex flex-col" style={{ flex: '4 1 0' }}>
            <ProjectChatCanvas
              canvas={canvas}
              onUpdateItem={handleUpdateCanvasItem}
              onDeleteItem={handleDeleteCanvasItem}
              onAddItem={handleAddCanvasItem}
              onReviewApply={() => setShowApplyDialog(true)}
              flashSections={flashSections}
            />
          </div>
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
                    <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                      <span className="text-xs text-text-tertiary">Thinking...</span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
              <ChatInputBar
                value={input}
                onChange={setInput}
                onSend={handleSend}
                disabled={!isConnected || sending}
                sending={sending}
                placeholder={isConnected ? 'Message Dex…' : 'Disconnected'}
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
