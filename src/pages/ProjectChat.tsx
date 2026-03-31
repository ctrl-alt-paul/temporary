/**
 * Project Chat page — split-panel (chat left, canvas right) for directing project changes.
 * Follows the same architecture as IdeasLab.tsx: browser-direct gateway, no server proxy.
 * Phase C: multi-session management, import assessment, mobile polish.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Loader2, MessageSquare, LayoutGrid, Pin, Search,
  X as XIcon, Plus, MoreVertical, History, ChevronDown, Clock,
  Trash2, Check,
} from 'lucide-react'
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
  ensureSession, createSession, updateSession, getSessionHistory,
  deleteSession, clearNeedsAssessment,
  CANVAS_SECTIONS, SECTION_LABELS,
} from '@/services/ProjectChatService'
import type { ChatModelInfo } from '@/services/ProjectChatService'
import type {
  ProjectCanvasState, ProjectChatSection, ProjectChatExtraction,
  ProjectChatMessage, ApplyResult, ProjectChatSession,
} from '@/services/ProjectChatService'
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

// ─── Session History Dropdown ────────────────────────────────────────────────

function SessionHistoryDropdown({
  sessions,
  activeSessionId,
  projectId,
  onViewSession,
  onDeleteSession,
  onClose,
}: {
  sessions: ProjectChatSession[]
  activeSessionId: string | null
  projectId: string
  onViewSession: (sessionId: string) => void
  onDeleteSession: (sessionId: string) => void
  onClose: () => void
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.session-history-dropdown')) onClose()
    }
    setTimeout(() => document.addEventListener('click', handler), 0)
    return () => document.removeEventListener('click', handler)
  }, [onClose])

  const archived = sessions.filter(s => s.status === 'archived')

  return (
    <div className="session-history-dropdown absolute right-0 top-full mt-1 z-50 bg-bg-secondary border border-border rounded-lg shadow-lg py-1 w-72 max-h-80 overflow-y-auto">
      <div className="px-3 py-1.5 text-[10px] text-text-tertiary font-medium uppercase tracking-wider">
        Session History
      </div>
      {archived.length === 0 ? (
        <div className="px-3 py-3 text-xs text-text-tertiary text-center">No previous sessions</div>
      ) : (
        archived.map(s => (
          <div key={s.id} className="group relative">
            <button
              onClick={() => onViewSession(s.id)}
              className="w-full px-3 py-2 text-left hover:bg-bg-hover transition-colors"
            >
              <div className="flex items-center gap-2">
                <Clock className="w-3 h-3 text-text-tertiary shrink-0" />
                <span className="text-xs text-text-primary font-medium truncate flex-1">
                  {s.title || 'Untitled session'}
                </span>
              </div>
              {s.summary && (
                <p className="text-[10px] text-text-tertiary mt-0.5 line-clamp-2 ml-5">{s.summary}</p>
              )}
              <p className="text-[10px] text-text-tertiary/50 mt-0.5 ml-5">
                {new Date(s.created_at).toLocaleDateString()}
              </p>
            </button>
            {/* Delete button — visible on hover */}
            {confirmDeleteId === s.id ? (
              <div className="absolute right-1 top-1 flex items-center gap-1 bg-bg-secondary border border-border rounded px-1.5 py-0.5">
                <span className="text-[10px] text-text-tertiary">Delete?</span>
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteSession(s.id); setConfirmDeleteId(null) }}
                  className="text-[10px] text-accent-red hover:text-accent-red/80 font-medium"
                >
                  Yes
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(null) }}
                  className="text-[10px] text-text-tertiary hover:text-text-secondary"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(s.id) }}
                className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 text-text-tertiary hover:text-accent-red transition-all p-0.5"
                title="Delete session"
              >
                <XIcon className="w-3 h-3" />
              </button>
            )}
          </div>
        ))
      )}
    </div>
  )
}

// ─── Session Transcript Viewer (read-only) ───────────────────────────────────

function SessionTranscriptViewer({
  projectId, sessionId, onBack, onDelete, onRenameSession,
}: {
  projectId: string; sessionId: string; onBack: () => void; onDelete: () => void; onRenameSession: (title: string) => void
}) {
  const queryClient = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['session-history', projectId, sessionId],
    queryFn: () => getSessionHistory(projectId, sessionId),
  })
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleInput, setTitleInput] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Sync title input when data loads
  useEffect(() => {
    if (data?.session?.title) setTitleInput(data.session.title)
  }, [data?.session?.title])

  const handleSaveTitle = () => {
    const trimmed = titleInput.trim()
    if (trimmed && trimmed !== data?.session?.title) {
      onRenameSession(trimmed)
    }
    setEditingTitle(false)
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border bg-bg-secondary shrink-0">
        <button onClick={onBack} className="text-text-tertiary hover:text-text-primary p-1">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          {editingTitle ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={titleInput}
                onChange={e => setTitleInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleSaveTitle(); if (e.key === 'Escape') setEditingTitle(false) }}
                className="flex-1 bg-bg-tertiary border border-accent-cyan/50 rounded px-2 py-0.5 text-xs text-text-primary focus:border-accent-cyan focus:outline-none"
                autoFocus
              />
              <button onClick={handleSaveTitle} className="text-accent-cyan p-0.5"><Check className="w-3 h-3" /></button>
              <button onClick={() => setEditingTitle(false)} className="text-text-tertiary p-0.5"><XIcon className="w-3 h-3" /></button>
            </div>
          ) : (
            <button onClick={() => setEditingTitle(true)} className="text-left w-full group">
              <p className="text-xs font-medium text-text-primary truncate group-hover:text-accent-cyan transition-colors">
                {data?.session?.title || 'Session transcript'}
              </p>
              <p className="text-[10px] text-text-tertiary">Read-only · click to rename</p>
            </button>
          )}
        </div>
        {/* Delete session button */}
        {confirmDelete ? (
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[10px] text-text-tertiary">Delete?</span>
            <button onClick={onDelete} className="text-[10px] text-accent-red font-medium">Yes</button>
            <button onClick={() => setConfirmDelete(false)} className="text-[10px] text-text-tertiary">No</button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="text-text-tertiary hover:text-accent-red p-1 shrink-0"
            title="Delete session"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {isLoading && (
          <div className="flex justify-center py-8">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        )}
        {data?.messages?.map(msg => {
          const isUser = msg.role === 'user'
          return (
            <div key={msg.id} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed opacity-70',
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
                      [&_pre_code]:text-xs"
                    dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(msg.content) }}
                  />
                )}
              </div>
            </div>
          )
        })}
        {data?.session?.summary && (
          <div className="mt-4 p-3 rounded-lg bg-accent-cyan/5 border border-accent-cyan/10">
            <p className="text-[10px] text-text-tertiary uppercase font-medium mb-1">Session Summary</p>
            <p className="text-xs text-text-secondary">{data.session.summary}</p>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Overflow Menu (mobile & desktop) ────────────────────────────────────────

function OverflowMenu({
  onNewSession,
  onShowHistory,
  onAnalyse,
  hasPath,
  onClose,
}: {
  onNewSession: () => void
  onShowHistory: () => void
  onAnalyse: () => void
  hasPath: boolean
  onClose: () => void
}) {
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.overflow-menu')) onClose()
    }
    setTimeout(() => document.addEventListener('click', handler), 0)
    return () => document.removeEventListener('click', handler)
  }, [onClose])

  return (
    <div className="overflow-menu absolute right-0 top-full mt-1 z-50 bg-bg-secondary border border-border rounded-lg shadow-lg py-1 w-44">
      <button
        onClick={() => { onNewSession(); onClose() }}
        className="w-full px-3 py-2 text-xs text-text-primary hover:bg-bg-hover text-left flex items-center gap-2"
      >
        <Plus className="w-3.5 h-3.5" /> New Session
      </button>
      <button
        onClick={() => { onShowHistory(); onClose() }}
        className="w-full px-3 py-2 text-xs text-text-primary hover:bg-bg-hover text-left flex items-center gap-2"
      >
        <History className="w-3.5 h-3.5" /> Session History
      </button>
      {hasPath && (
        <button
          onClick={() => { onAnalyse(); onClose() }}
          className="w-full px-3 py-2 text-xs text-text-primary hover:bg-bg-hover text-left flex items-center gap-2"
        >
          <Search className="w-3.5 h-3.5" /> Analyse Codebase
        </button>
      )}
    </div>
  )
}

// ─── Main page component ────────────────────────────────────────────────────

export default function ProjectChat() {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()
  const { isConnected } = useGatewayStatus()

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

  // Session state
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [viewingSessionId, setViewingSessionId] = useState<string | null>(null)
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false)
  const [showOverflowMenu, setShowOverflowMenu] = useState(false)
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false)
  const [headerTitleInput, setHeaderTitleInput] = useState('')
  const sessionInitRef = useRef(false)
  const assessmentTriggeredRef = useRef(false)
  // Tracks whether we're waiting for a summary response before archiving
  const pendingArchiveRef = useRef(false)

  // ─── Data ───────────────────────────────────────────────────────────────

  // Project detail (for header, stage, pipeline status, needs_assessment)
  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId!),
    enabled: !!projectId,
  })
  const project = projectQuery.data?.project as any ?? null

  // Chat messages + canvas state, scoped to active session
  const chatQuery = useQuery({
    queryKey: ['project-chat', projectId, activeSessionId],
    queryFn: () => getProjectChatData(projectId!, activeSessionId),
    enabled: !!projectId,
  })

  const messages: ProjectChatMessage[] = chatQuery.data?.messages ?? []
  const sessions: ProjectChatSession[] = chatQuery.data?.sessions ?? []
  const emptyCanvas: ProjectCanvasState = {
    sections: Object.fromEntries(CANVAS_SECTIONS.map(s => [s, []])) as any,
    actionableCount: 0, totalItems: 0,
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
    ensureSession(projectId).then(session => {
      setActiveSessionId(session.id)
    }).catch(err => console.error('[ProjectChat] Failed to ensure session:', err))
  }, [projectId])

  // Sync activeSessionId from server response when it arrives
  useEffect(() => {
    if (chatQuery.data?.activeSessionId && !activeSessionId) {
      setActiveSessionId(chatQuery.data.activeSessionId)
    }
  }, [chatQuery.data?.activeSessionId, activeSessionId])

  // ─── Import assessment — auto-trigger analysis when needs_assessment ────

  useEffect(() => {
    if (!project || !projectId || assessmentTriggeredRef.current) return
    if (!project.needs_assessment || !project.path || !isConnected) return
    if (!activeSessionId) return

    assessmentTriggeredRef.current = true
    handleAnalysis('Full codebase overview — this is a newly imported project. Provide a structured assessment.', undefined, true)
  }, [project, projectId, isConnected, activeSessionId])

  // ─── Draft persistence ──────────────────────────────────────────────────

  useEffect(() => {
    if (!projectId) return
    fetch(`/api/chat-draft/project-chat:${projectId}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.draft) setInput(d.draft) })
      .catch(() => {})
  }, [projectId])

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

  const effectiveChatModel = resolveEffectiveChatModel(chatModelQuery.data)

  // Patch session model before sending
  const ensureSessionModel = useCallback(async () => {
    if (!projectId || !effectiveChatModel) return
    const sessionKey = `project-chat:${projectId}:${activeSessionId || 'default'}`
    await patchSession(sessionKey, { model: effectiveChatModel })
  }, [projectId, effectiveChatModel, activeSessionId])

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
  const activeSessionIdRef = useRef<string | null>(null)
  activeSessionIdRef.current = activeSessionId

  const flashSectionRef = useRef(flashSection)
  flashSectionRef.current = flashSection

  // Ref for archiveAndCreateNewSession so the event handler can call it without stale closure
  const archiveAndCreateNewSessionRef = useRef<() => Promise<void>>(() => Promise.resolve())

  useEffect(() => {
    const unsubscribe = gateway.onEvent(async (ev: any) => {
      if (ev.event !== 'chat' || !ev.payload) return
      const payload = ev.payload as { runId?: string; sessionKey?: string; state?: string; errorMessage?: string }
      const done = payload.state === 'final' || payload.state === 'aborted' || payload.state === 'error'
      if (!done) return
      if (payload.runId !== currentRunIdRef.current) return

      const pid = projectIdRef.current
      const sid = activeSessionIdRef.current
      currentRunIdRef.current = ''
      setSending(false)

      if (payload.state === 'error') {
        const errMsg = payload.errorMessage || 'Agent encountered an error'
        console.error('[ProjectChat] Run error:', errMsg)
        if (pid) {
          await addMessage(pid, 'assistant', `⚠️ Error: ${errMsg}`, undefined, sid)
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
        }, sid)

        // If we're waiting for a summary before archiving, use the response as summary
        if (pendingArchiveRef.current) {
          pendingArchiveRef.current = false
          // Store the summary on the session, then archive and create new session
          if (sid) {
            try {
              await updateSession(pid, sid, { summary: displayText.slice(0, 500) })
            } catch { /* summary save failed, continue anyway */ }
          }
          await archiveAndCreateNewSessionRef.current()
          return
        }

        // Apply extractions to canvas
        if (extractions.length > 0) {
          const emptyFallback: ProjectCanvasState = {
            sections: Object.fromEntries(CANVAS_SECTIONS.map(s => [s, []])) as any,
            actionableCount: 0, totalItems: 0,
          }
          const currentCanvas = queryClient.getQueryData<any>(['project-chat', pid, sid])?.canvas ?? emptyFallback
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
      await addMessage(projectId, 'user', userText, undefined, activeSessionId)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })

      await ensureSessionModel()

      const { systemPrompt } = await getPromptState(projectId)
      const sessionKey = `project-chat:${projectId}:${activeSessionId || 'default'}`
      const fullMessage = `${systemPrompt}\n\n---\n\nCEO:\n${userText}`

      const { runId, error } = await sendMessage(sessionKey, fullMessage)
      if (error) throw new Error(error.message)

      currentRunIdRef.current = runId
    } catch (err) {
      console.error('[ProjectChat] Send failed:', err)
      await addMessage(projectId, 'assistant', `⚠️ Error: ${(err as Error).message}`, undefined, activeSessionId)
      queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
      setSending(false)
    }
  }

  // ─── Session management ─────────────────────────────────────────────────

  /** Start a new session — generates summary for current, archives it, creates new */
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

    // Request summary from Dex before archiving (only if there are messages)
    if (messages.length > 0 && isConnected) {
      try {
        await ensureSessionModel()
        const { systemPrompt } = await getPromptState(projectId)
        const sessionKey = `project-chat:${projectId}:${activeSessionId}`
        const summaryPrompt = `${systemPrompt}\n\n---\n\nCEO:\nThis session is ending. Write a 2-3 sentence summary of what we discussed and decided. Be concise. Do not use extraction tags.`
        const { runId, error } = await sendMessage(sessionKey, summaryPrompt)
        if (!error) {
          // Wait briefly for the summary to come back, then archive
          // The gateway event handler will store the message; we archive after a short delay
          setSending(true)
          currentRunIdRef.current = runId
          // Schedule archive after response arrives (handled in a ref-based approach)
          pendingArchiveRef.current = true
          return
        }
      } catch (err) {
        console.warn('[ProjectChat] Summary generation failed, archiving without summary:', err)
      }
    }

    // If no messages or summary failed, archive directly
    await archiveAndCreateNewSession()
  }

  /** Archive current session and create a new one */
  const archiveAndCreateNewSession = async () => {
    if (!projectId || !activeSessionId) return
    await updateSession(projectId, activeSessionId, { status: 'archived' })
    const newSession = await createSession(projectId)
    setActiveSessionId(newSession.id)
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
  }

  // Keep ref in sync so the gateway event handler can call it
  archiveAndCreateNewSessionRef.current = archiveAndCreateNewSession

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

  /** View a past session's transcript (read-only) */
  const handleViewSession = (sessionId: string) => {
    setViewingSessionId(sessionId)
    setShowHistoryDropdown(false)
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
    queryClient.invalidateQueries({ queryKey: ['project-chat', projectId] })
    queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    queryClient.invalidateQueries({ queryKey: ['brief-versions', projectId] })
    queryClient.invalidateQueries({ queryKey: ['kanban'] })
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

      // Inject analysis results for Dex's interpretation
      setAnalysing(false)
      await ensureSessionModel()
      const { systemPrompt } = await getPromptState(projectId)
      const sessionKey = `project-chat:${projectId}:${activeSessionId || 'default'}`
      const contextNote = isImportAssessment
        ? "This project was just imported. Provide a structured assessment of the codebase and suggest cleanup tasks. Add findings to the canvas."
        : "I ran a code analysis. Here are the results — interpret them and suggest any actions:"
      const fullMessage = `${systemPrompt}\n\n---\n\nCEO:\n${contextNote}\n\n${result.result}`
      const { runId, error } = await sendMessage(sessionKey, fullMessage)
      if (error) throw new Error(error.message)
      setSending(true)
      currentRunIdRef.current = runId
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

        {/* Desktop session controls */}
        {isDesktop && (
          <div className="flex items-center gap-1">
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
          <button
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
