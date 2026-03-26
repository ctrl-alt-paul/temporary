import { useState, useEffect, useRef, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Button, Badge, Skeleton, Modal } from '@/components/ui'
import { EditSessionLabelDialog } from '@/components/EditSessionLabelDialog'
import { NewSessionDialog } from '@/components/NewSessionDialog'
import { gateway, getAgents, listSessions, listModels, sendMessage, getChatHistory, abortChat, getPrompts, getAppState, putAppState, formatDate, formatTime, formatDateTime, patchSession } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import type { ContentBlock, ChatAttachmentPayload, ChatEventPayload, ChatMessage } from '@/types'
import { renderAssistantMarkdown } from '@/ui/markdown'
import { Send, StopCircle, Loader2, User, Bot, Plus, ChevronDown, ChevronUp, Wrench, MessageSquare, Paperclip, X, ImageOff, BookOpen, MoreVertical, Pencil, Check, ArrowUp, ArrowDown, Copy, Mic, Volume2, VolumeX } from 'lucide-react'
import { useVoiceInput, applyVoiceCommands } from '@/hooks/useVoiceInput'
import { useVoiceTTS } from '@/hooks/useVoiceTTS'

// Extract text from message content blocks for clipboard (markdown for assistant, plain for user)
function getMessageCopyText(msg: ChatMessage): string {
  if (!Array.isArray(msg.content)) return String(msg.content ?? '')
  return (msg.content as ContentBlock[])
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text ?? '')
    .join('\n\n')
}

// Small copy-to-clipboard button; shows Check briefly after copy
function CopyMessageButton({ text, className = '' }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!text.trim()) return
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  if (!text.trim()) return null
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'Copied' : 'Copy to clipboard'}
      title={copied ? 'Copied' : 'Copy to clipboard'}
      className={`p-1 rounded text-text-tertiary hover:text-text-primary hover:bg-bg-secondary/80 transition-colors focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-accent-green" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  )
}

// Render a chat message's content blocks, concatenating text for assistant messages
// so markdown and tables can be parsed across the whole message.
function renderMessageBlocks(
  msg: ChatMessage,
  setExpandedImageUrl: (url: string | null) => void,
): JSX.Element[] {
  const elements: JSX.Element[] = []
  let textBuffer: string[] = []
  let keyCounter = 0

  const flushText = () => {
    if (textBuffer.length === 0) return
    const text = textBuffer.join('\n\n')
    if (msg.role === 'assistant') {
      const html = renderAssistantMarkdown(text)
      elements.push(
        <div
          key={`msg-text-${keyCounter++}`}
          className="chat-assistant-content text-sm leading-[1.35] whitespace-normal break-words
            [&_strong]:font-bold [&_em]:italic
            [&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-3 [&_ol+p]:mt-3 [&_p+p]:mt-3
            [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5
            [&_code]:font-mono [&_code]:text-[0.78rem]
            [&_code]:inline-flex [&_code]:items-center
            [&_code]:px-2 [&_code]:py-0.5 [&_code]:rounded-md
            [&_code]:bg-bg-tertiary [&_code]:text-text-primary [&_code]:border [&_code]:border-border
            [&_pre]:bg-bg-tertiary [&_pre]:rounded-md [&_pre]:p-3
            [&_pre_code]:text-xs
            [&_table]:border-collapse [&_table]:mt-2
            [&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border
            [&_th]:px-3 [&_td]:px-3 [&_th]:py-1 [&_td]:py-1"
          dangerouslySetInnerHTML={{ __html: html }}
        />,
      )
    } else {
      elements.push(
        <p
          key={`msg-text-${keyCounter++}`}
          className="text-sm whitespace-pre-wrap break-words"
        >
          {text}
        </p>,
      )
    }
    textBuffer = []
  }

  (msg.content ?? []).forEach((block, index) => {
    if (block.type === 'text') {
      const text = block.text ?? ''
      if (text) {
        textBuffer.push(text)
      }
      return
    }

    flushText()

    if (block.type === 'tool_call') {
      elements.push(
        <ToolCallBlock key={`tool-${index}`} block={block as ContentBlock} index={index} />,
      )
      return
    }

    if (block.type === 'image') {
      elements.push(
        <ImageBlock
          key={`img-${index}`}
          block={block as ContentBlock}
          onExpand={(url) => setExpandedImageUrl(url)}
        />,
      )
    }
  })

  flushText()

  return elements
}

// Gateway accepts image attachments only (base64 + mimeType); ~5MB limit
const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024
const MAX_ATTACHMENTS = 5

// Display name for a session: label or displayName when set, otherwise channel (e.g. "direct")
function getSessionDisplayName(session: { label?: string | null; displayName?: string | null; channel?: string }): string {
  const name = session.label ?? session.displayName ?? session.channel
  return typeof name === 'string' && name.trim() ? name.trim() : session.channel ?? 'direct'
}

// Fixed prompt IDs for Chat buttons (body from server prompts; fallback if API unavailable)
const PROMPT_ID_SAVE_TO_MEMORY = 'save_to_memory'
const PROMPT_ID_SAVE_TO_MEMORY_AND_NEW = 'save_to_memory_and_new'
const MEMORY_SAVED_MARKER = 'memory saved'

/** Whether to send immediately or enqueue; used so send-vs-enqueue logic can be unit-tested. */

// UUID generation with fallback for non-secure contexts (plain HTTP on LAN)
function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}

export function getSendMode(isStreaming: boolean, isPending: boolean): 'send' | 'enqueue' {
  return !isStreaming && !isPending ? 'send' : 'enqueue'
}

/** Effective model for display: session model, else agent default, else first available model id. */
export function getEffectiveModel(
  sessionModel?: string | null,
  agentDefaultModel?: string | null,
  firstModelId?: string
): string {
  const session = sessionModel?.trim()
  const agent = agentDefaultModel?.trim()
  return session || agent || firstModelId || ''
}

/** True if the last assistant message contains "Memory Saved" (by itself or at end; case-insensitive, punctuation allowed). */
function lastAssistantMessageHasMemorySaved(messages: { role: string; content: ContentBlock[] }[]): boolean {
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  if (!lastAssistant?.content?.length) return false
  const text = (lastAssistant.content as ContentBlock[])
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text ?? '')
    .join('')
    .trim()
  if (!text) return false
  const normalized = text.replace(/[.!?]+$/, '').trim().toLowerCase()
  return normalized === MEMORY_SAVED_MARKER || normalized.endsWith(MEMORY_SAVED_MARKER)
}

interface PendingAttachment {
  id: string
  mimeType: string
  data: string
  name?: string
}

/** Queued message (sent when current run finishes); supports edit/remove before send. */
interface QueuedMessage {
  id: string
  message: string
  attachments?: PendingAttachment[]
}

// Normalise image block to a data URL for display (gateway may return raw base64 or full URL)
function imageBlockToDataUrl(block: ContentBlock): string | null {
  if (block.type !== 'image' || !block.data) return null
  if (block.data.startsWith('data:')) return block.data
  return `data:${block.mimeType || 'image/png'};base64,${block.data}`
}

// Image in message: thumbnail (click to expand) or placeholder when gateway stripped data
function ImageBlock({
  block,
  onExpand,
}: {
  block: ContentBlock
  onExpand: (dataUrl: string) => void
}) {
  const dataUrl = imageBlockToDataUrl(block)
  if (dataUrl) {
    return (
      <div className="mt-1">
        <button
          type="button"
          onClick={() => onExpand(dataUrl)}
          className="block w-full text-left rounded overflow-hidden focus:outline-none focus:ring-2 focus:ring-accent-cyan/50"
        >
          <img src={dataUrl} alt="" className="max-w-full rounded max-h-48 object-contain cursor-pointer" />
        </button>
      </div>
    )
  }
  return (
    <div className="mt-1">
      <button
        type="button"
        title="Image not stored in history (gateway omits for size)"
        className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-tertiary/80 text-text-tertiary text-xs hover:bg-bg-tertiary transition-colors"
      >
        <ImageOff className="w-3.5 h-3.5" />
        Image {block.bytes != null ? `(${(block.bytes / 1024).toFixed(1)} KB)` : ''}
      </button>
    </div>
  )
}

// Format tool call block for clipboard (tool name + input + result)
function formatToolCallForCopy(block: ContentBlock): string {
  const name = block.toolName ?? 'tool'
  const formatJson = (v: unknown) => {
    if (v === undefined || v === null) return '—'
    try {
      return typeof v === 'string' ? v : JSON.stringify(v, null, 2)
    } catch {
      return String(v)
    }
  }
  const parts: string[] = [`[Tool: ${name}]`]
  if (block.input !== undefined) parts.push(`Input:\n${formatJson(block.input)}`)
  if (block.result !== undefined) parts.push(`Result:\n${formatJson(block.result)}`)
  return parts.join('\n\n')
}

// Expandable tool call row: show tool name, expand on click to show input/result
function ToolCallBlock({ block, index: _index }: { block: ContentBlock; index: number }) {
  const [expanded, setExpanded] = useState(false)
  const name = block.toolName ?? 'tool'
  const hasDetails = block.input !== undefined || block.result !== undefined
  const formatJson = (v: unknown) => {
    if (v === undefined || v === null) return '—'
    try {
      return typeof v === 'string' ? v : JSON.stringify(v, null, 2)
    } catch {
      return String(v)
    }
  }
  return (
    <div className="mt-2 rounded-md border border-border bg-bg-secondary/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-bg-tertiary/50 transition-colors"
      >
        <span className="flex items-center gap-2 text-accent-cyan">
          <Wrench className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="font-medium">{name}</span>
        </span>
        {hasDetails && (
          <span className="text-text-tertiary text-xs flex items-center gap-1">
            {expanded ? (
              <>
                Hide details <ChevronUp className="w-3 h-3" />
              </>
            ) : (
              <>
                Show details <ChevronDown className="w-3 h-3" />
              </>
            )}
          </span>
        )}
      </button>
      {expanded && hasDetails && (
        <div className="relative px-3 py-2 border-t border-border space-y-2 text-xs font-mono text-text-secondary bg-bg-primary/50">
          <div className="absolute top-2 right-2">
            <CopyMessageButton text={formatToolCallForCopy(block)} />
          </div>
          {block.input !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Input</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-32 overflow-y-auto rounded p-2 bg-bg-tertiary">
                {formatJson(block.input)}
              </pre>
            </div>
          )}
          {block.result !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Result</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-32 overflow-y-auto rounded p-2 bg-bg-tertiary">
                {formatJson(block.result)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Stats row under assistant messages: agent name, time, input/output tokens, ctx %, model (ctx red when ≥100%)
function AssistantMessageStats({
  message,
  agentDisplayName,
  contextTokens,
  formatTokens,
}: {
  message: ChatMessage
  agentDisplayName: string
  contextTokens: number | undefined
  formatTokens: (value: number) => string
}) {
  const time = formatTime(message.timestamp) || '—'
  const input = message.usage?.input ?? undefined
  const output = message.usage?.output ?? undefined
  const totalTokens = message.usage?.totalTokens
  const ctxPct =
    totalTokens != null && contextTokens != null && contextTokens > 0
      ? Math.round((totalTokens / contextTokens) * 100)
      : undefined
  const isCtxMax = ctxPct != null && ctxPct >= 100
  const model = message.model?.trim() || '—'

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-text-tertiary">
      <span className="font-medium text-text-secondary">{agentDisplayName}</span>
      <span>{time}</span>
      {input !== undefined ? (
        <span className="inline-flex items-center gap-0.5">
          <ArrowUp className="w-3 h-3 shrink-0" aria-hidden />
          {formatTokens(input)}
        </span>
      ) : (
        <span>↑ —</span>
      )}
      {output !== undefined ? (
        <span className="inline-flex items-center gap-0.5">
          <ArrowDown className="w-3 h-3 shrink-0" aria-hidden />
          {formatTokens(output)}
        </span>
      ) : (
        <span>↓ —</span>
      )}
      {ctxPct !== undefined ? (
        <span className={isCtxMax ? 'text-accent-red font-medium' : undefined}>
          {ctxPct}% ctx
        </span>
      ) : (
        <span>— ctx</span>
      )}
      <span className="px-1.5 py-0.5 rounded bg-bg-tertiary text-text-secondary">{model}</span>
    </div>
  )
}


// ─── Server-backed draft persistence ─────────────────────────────────
const QUEUE_STORAGE_KEY = 'ps-chat-queue'

// Debounce timer for save — avoids hammering the server on every keystroke
let _draftSaveTimer: ReturnType<typeof setTimeout> | null = null

function saveDraftToStorage(sessionKey: string, message: string) {
  if (!sessionKey) return
  if (_draftSaveTimer) clearTimeout(_draftSaveTimer)
  _draftSaveTimer = setTimeout(() => {
    fetch(`/api/chat-draft/${encodeURIComponent(sessionKey)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft: message }),
    }).catch(() => {})
  }, 500)
}

async function loadDraftFromStorage(sessionKey: string): Promise<string> {
  if (!sessionKey) return ''
  try {
    const res = await fetch(`/api/chat-draft/${encodeURIComponent(sessionKey)}`)
    if (!res.ok) return ''
    const data = await res.json()
    return typeof data.draft === 'string' ? data.draft : ''
  } catch { return '' }
}

function saveQueueToStorage(sessionKey: string, queue: QueuedMessage[]) {
  if (!sessionKey) return
  try {
    const all = JSON.parse(localStorage.getItem(QUEUE_STORAGE_KEY) || '{}')
    if (queue.length > 0) {
      // Strip attachment data from persisted queue (too large for localStorage)
      all[sessionKey] = queue.map(q => ({ id: q.id, message: q.message }))
    } else {
      delete all[sessionKey]
    }
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(all))
  } catch { /* localStorage unavailable */ }
}

function loadQueueFromStorage(sessionKey: string): QueuedMessage[] {
  if (!sessionKey) return []
  try {
    const all = JSON.parse(localStorage.getItem(QUEUE_STORAGE_KEY) || '{}')
    const items = all[sessionKey]
    if (!Array.isArray(items)) return []
    return items.filter((i: any) => i?.id && i?.message).map((i: any) => ({ id: i.id, message: i.message }))
  } catch { return [] }
}
export default function Chat() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const { isConnected } = useGatewayStatus()
  const [selectedAgent, setSelectedAgent] = useState<string>(() => searchParams.get('agent') ?? '')
  const [selectedSession, setSelectedSession] = useState<string>(() => searchParams.get('session') ?? '')
  const [message, setMessage] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [currentRunId, setCurrentRunId] = useState<string>('')
  const [isAtBottom, setIsAtBottom] = useState(true)
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [expandedImageUrl, setExpandedImageUrl] = useState<string | null>(null)
  const messagesScrollRef = useRef<HTMLDivElement>(null)
  // Cache sent image data so omitted images in history can still render
  const sentImagesRef = useRef<Map<string, Array<{ mimeType: string; data: string }>>>(new Map())
  const messageInputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Per-session draft (unsent message + attachments); persist when switching sessions
  const draftsRef = useRef<Record<string, { message: string; attachments: PendingAttachment[] }>>({})
  const prevSessionRef = useRef<string>(selectedSession)
  // Refs for gateway chat event handler (avoids stale closure)
  const currentRunIdRef = useRef<string>('')
  const selectedSessionRef = useRef<string>('')
  const drainInProgressRef = useRef(false)
  // Save to Memory & New chat: wait for "Memory Saved" then 10s then /new; alert if not found
  const [pendingLogAndNew, setPendingLogAndNew] = useState(false)
  const [saveToMemoryAlert, setSaveToMemoryAlert] = useState<string | null>(null)
  const logAndNewRef = useRef<{
    messageCountWhenSent: number
    sessionKey: string
    timeout10s: ReturnType<typeof setTimeout> | null
    timeout90s: ReturnType<typeof setTimeout> | null
  }>({ messageCountWhenSent: 0, sessionKey: '', timeout10s: null, timeout90s: null })
  const [selectedPromptId, setSelectedPromptId] = useState<string>('')
  // Message queue: when streaming, Send enqueues; when run finishes, head is sent automatically
  const [messageQueue, setMessageQueue] = useState<QueuedMessage[]>([])
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null)
  const [editingQueueText, setEditingQueueText] = useState('')
  // Mobile-only: more menu (⋯) and prompts dialog (P) visibility; prompt selection in P dialog
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [mobilePromptsOpen, setMobilePromptsOpen] = useState(false)
  const [mobilePromptId, setMobilePromptId] = useState<string>('')
  // Edit session label dialog (same row as Save to Memory / New chat)
  const [editLabelOpen, setEditLabelOpen] = useState(false)
  // New session with label dialog
  const [newSessionLabelOpen, setNewSessionLabelOpen] = useState(false)
  // Optimistic model override per session so dropdown doesn't revert when refetch returns stale/missing model
  const [modelOverrideBySession, setModelOverrideBySession] = useState<Record<string, string>>({})

  const { data: agentsData, isLoading: agentsLoading } = useQuery({
    queryKey: ['agents'],
    queryFn: getAgents,
    enabled: isConnected,
  })

  const agents = agentsData?.agents ?? []
  const agentsError = agentsData?.error

  const { data: sessionsData, isLoading: sessionsLoading } = useQuery({
    queryKey: ['sessions', selectedAgent],
    queryFn: () => listSessions(),
    enabled: isConnected && !!selectedAgent,
  })

  const sessions = sessionsData?.sessions ?? []

  const { data: modelsData, isLoading: modelsLoading } = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    enabled: isConnected,
  })

  const models = modelsData?.models ?? []
  const modelsError = modelsData?.error

  const { data: messagesData, isLoading: messagesLoading, refetch: refetchMessages } = useQuery({
    queryKey: ['chatHistory', selectedSession],
    queryFn: () => getChatHistory(selectedSession, 200),
    enabled: isConnected && !!selectedSession,
    refetchInterval: isStreaming ? 2000 : (selectedSession ? 5000 : false),
  })

  const messages = messagesData?.messages ?? []


  // Enrich messages: restore cached image data for omitted/stripped images in user messages
  const enrichedMessages = (() => {
    const cache = sentImagesRef.current.get(selectedSession)
    if (!cache?.length) return messages
    let cacheIdx = 0
    return messages.map((msg) => {
      if (msg.role !== 'user' || !Array.isArray(msg.content)) return msg
      const hasOmitted = msg.content.some(
        (b) => b.type === 'image' && !b.data
      )
      if (!hasOmitted) return msg
      const patched = msg.content.map((block) => {
        if (block.type !== 'image' || block.data) return block
        if (cacheIdx < cache.length) {
          const cached = cache[cacheIdx++]
          return { ...block, data: cached.data, mimeType: cached.mimeType || block.mimeType }
        }
        return block
      })
      return { ...msg, content: patched }
    })
  })()
  const { data: promptsData, isLoading: promptsLoading, isError: promptsError } = useQuery({
    queryKey: ['prompts'],
    queryFn: getPrompts,
    staleTime: 60_000,
  })

  const prompts = promptsData?.prompts ?? []

  const sendMutation = useMutation({
    mutationFn: ({
      sessionKey,
      message,
      attachments: att,
      fromQueue,
    }: {
      sessionKey: string
      message: string
      attachments?: ChatAttachmentPayload[]
      fromQueue?: boolean
    }) => sendMessage(sessionKey, message, att),
    onSuccess: (data, variables) => {
      setCurrentRunId(data.runId)
      setIsStreaming(true)
      if (variables.message === '/new') {
        queryClient.invalidateQueries({ queryKey: ['chatHistory', variables.sessionKey] })
        setIsStreaming(false)
      }
    },
  })

  const abortMutation = useMutation({
    mutationFn: ({ sessionKey, runId }: { sessionKey: string; runId: string }) =>
      abortChat(sessionKey, runId),
    onSuccess: () => {
      setIsStreaming(false)
      setCurrentRunId('')
      refetchMessages()
    },
  })

  const patchSessionMutation = useMutation({
    mutationFn: ({
      sessionKey,
      model,
      label,
    }: {
      sessionKey: string
      model?: string
      label?: string | null
    }) => patchSession(sessionKey, { model, label }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions', selectedAgent] })
    },
    onError: (_err, variables) => {
      // Only clear optimistic model override when we were patching model
      if (variables.model !== undefined) {
        setModelOverrideBySession((prev) => {
          const next = { ...prev }
          delete next[variables.sessionKey]
          return next
        })
      }
    },
  })

  // Keep refs in sync so gateway chat handler always sees current run/session
  currentRunIdRef.current = currentRunId
  selectedSessionRef.current = selectedSession

  // Subscribe to gateway chat events: re-enable input when agent finishes (final/aborted/error)
  useEffect(() => {
    const unsubscribe = gateway.onEvent((ev) => {
      if (ev.event !== 'chat' || !ev.payload) return
      const payload = ev.payload as ChatEventPayload
      const done = payload.state === 'final' || payload.state === 'aborted' || payload.state === 'error'
      if (!done) return
      if (payload.runId !== currentRunIdRef.current || payload.sessionKey !== selectedSessionRef.current) return
      setIsStreaming(false)
      setCurrentRunId('')
      queryClient.invalidateQueries({ queryKey: ['chatHistory', payload.sessionKey] })
      if (payload.state === 'error' && payload.errorMessage) {
        console.error('[Chat] Run error:', payload.errorMessage)
      }
    })
    return unsubscribe
  }, [queryClient])

  // Drain queue: when run finishes and queue has items, send the first (then next when that run finishes)
  useEffect(() => {
    if (drainInProgressRef.current || isStreaming || messageQueue.length === 0 || sendMutation.isPending || !selectedSession) return
    const [head, ...rest] = messageQueue
    drainInProgressRef.current = true
    setMessageQueue(rest)
    // Immediately persist reduced queue to localStorage to prevent reload-duplicates
    saveQueueToStorage(selectedSession, rest)
    const attPayload: ChatAttachmentPayload[] | undefined = head.attachments?.length
      ? head.attachments.map(({ mimeType, data }) => ({
          mimeType,
          data,
          url: `data:${mimeType};base64,${data}`,
        }))
      : undefined
    // Cache queued images for history rendering
    if (head.attachments?.length) {
      const existing = sentImagesRef.current.get(selectedSession) ?? []
      sentImagesRef.current.set(selectedSession, [
        ...existing,
        ...head.attachments.map(({ mimeType, data }) => ({ mimeType, data })),
      ])
    }
    sendMutation.mutate(
      {
        sessionKey: selectedSession,
        message: head.message.trim() || '(attachment)',
        attachments: attPayload,
        fromQueue: true,
      },
      {
        onError: () => {
          // Re-insert failed message at front so user can retry or edit
          setMessageQueue((q) => [head, ...q])
        },
        onSettled: () => {
          drainInProgressRef.current = false
        },
      }
    )
  }, [isStreaming, messageQueue, selectedSession, sendMutation.isPending])

  // Load queue from storage when switching session (instead of clearing)
  useEffect(() => {
    setMessageQueue(loadQueueFromStorage(selectedSession))
    setEditingQueueId(null)
  }, [selectedSession])

  // Persist draft to localStorage on message change (skip when session just switched — prevSessionRef guards)
  useEffect(() => {
    if (prevSessionRef.current === selectedSession) {
      saveDraftToStorage(selectedSession, message)
    }
  }, [selectedSession, message])

  // Persist queue to localStorage on change (skip during session switch to avoid cross-session writes)
  useEffect(() => {
    if (prevSessionRef.current === selectedSession) {
      saveQueueToStorage(selectedSession, messageQueue)
    }
  }, [selectedSession, messageQueue])
  // Apply URL params when navigating from Sessions (Resume) or on load
  useEffect(() => {
    const urlAgent = searchParams.get('agent')
    const urlSession = searchParams.get('session')
    if (urlAgent) setSelectedAgent(urlAgent)
    if (urlSession) setSelectedSession(urlSession)
  }, [searchParams])

  // First time (no URL params): restore last agent/session from server app-state, or default to agent "main"
  useEffect(() => {
    const urlAgent = searchParams.get('agent')
    if (urlAgent) return
    getAppState()
      .then((state) => {
        const stored = state.chatLast
        if (stored?.agent) {
          setSelectedAgent(stored.agent)
          setSelectedSession(stored.session ?? '')
          const next = new URLSearchParams(searchParams)
          next.set('agent', stored.agent)
          if (stored.session) next.set('session', stored.session)
          else next.delete('session')
          setSearchParams(next, { replace: true })
          return
        }
        setSelectedAgent('main')
        const next = new URLSearchParams(searchParams)
        next.set('agent', 'main')
        next.delete('session')
        setSearchParams(next, { replace: true })
      })
      .catch(() => {
        setSelectedAgent('main')
        const next = new URLSearchParams(searchParams)
        next.set('agent', 'main')
        next.delete('session')
        setSearchParams(next, { replace: true })
      })
  }, [searchParams, setSearchParams])

  // Persist agent/session to server app-state so returning to Chat restores selection
  useEffect(() => {
    if (!selectedAgent || !selectedSession) return
    putAppState({ chatLast: { agent: selectedAgent, session: selectedSession } }).catch(() => {})
  }, [selectedAgent, selectedSession])

  // Reset scroll state when switching conversation
  useEffect(() => {
    setIsAtBottom(true)
  }, [selectedSession])

  // Per-session draft: save current draft when switching away, load draft when switching to a session
  useEffect(() => {
    const prev = prevSessionRef.current
    if (prev !== selectedSession) {
      draftsRef.current[prev] = { message, attachments }
      saveDraftToStorage(prev, message)
    }
    const memDraft = draftsRef.current[selectedSession]
    if (memDraft?.message) {
      // Have in-memory draft — use it immediately
      setMessage(memDraft.message)
      setAttachments(memDraft.attachments ?? [])
    } else {
      // No in-memory draft — load from server
      setMessage('')
      setAttachments([])
      loadDraftFromStorage(selectedSession).then(stored => {
        if (stored) setMessage(stored)
      })
    }
    prevSessionRef.current = selectedSession
  }, [selectedSession])
  // Default to main agent (or first) when none selected and no URL param
  useEffect(() => {
    const urlAgent = searchParams.get('agent')
    if (selectedAgent || urlAgent) return
    const main = agents.find((a) => a.id === 'main')
    const first = agents[0]
    const target = main ?? first
    if (target?.id) setSelectedAgent(target.id)
  }, [agents, selectedAgent, searchParams])

  const isDesktop = useIsDesktop()

  // First time (no session in URL): default to that agent's most recent session (desktop and mobile)
  useEffect(() => {
    if (searchParams.get('session')) return
    if (!selectedAgent || !sessions.length || selectedSession) return
    const forAgent = sessions
      .filter(
        (s) =>
          s.agentId === selectedAgent || (s.key && s.key.startsWith(`agent:${selectedAgent}:`))
      )
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    if (forAgent.length === 0) return
    setSelectedSession(forAgent[0].key)
    const next = new URLSearchParams(searchParams)
    next.set('agent', selectedAgent)
    next.set('session', forAgent[0].key)
    setSearchParams(next, { replace: true })
  }, [selectedAgent, sessions, selectedSession, searchParams, setSearchParams])

  // Match by agentId or by session key prefix (agent:agentId:...) so we show all sessions for this agent
  const agentSessions = sessions
    .filter(
      (s) =>
        s.agentId === selectedAgent || (s.key && s.key.startsWith(`agent:${selectedAgent}:`))
    )
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())

  const currentSession = selectedSession ? agentSessions.find((s) => s.key === selectedSession) : null
  const selectedAgentObj = agents.find((a) => a.id === selectedAgent) ?? null
  const effectiveModelFromServer = getEffectiveModel(
    currentSession?.model,
    selectedAgentObj?.defaultModel,
    models.length > 0 ? models[0].id : undefined
  )
  const effectiveModel = modelOverrideBySession[selectedSession] ?? effectiveModelFromServer

  function formatTokens(value: number): string {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
    if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
    return String(value)
  }

  const updateUrl = (agent: string, session: string) => {
    const next = new URLSearchParams(searchParams)
    if (agent) next.set('agent', agent)
    else next.delete('agent')
    if (session) next.set('session', session)
    else next.delete('session')
    setSearchParams(next, { replace: true })
  }

  // ---- Voice input & TTS ----
  const [ttsEnabled, setTtsEnabled] = useState(false)
  const handleAppendText = useCallback((text: string) => {
    setMessage(prev => {
      // Smart join
      const joined = !prev
        ? text
        : (prev.endsWith('\n') || /^[\n.,!?]/.test(text))
          ? prev + text
          : prev + ' ' + text
      // Apply voice commands to full accumulated message — catches commands said across session boundaries
      return applyVoiceCommands(joined)
    })
  }, [])
  const voice = useVoiceInput(handleAppendText)
  const tts = useVoiceTTS()

  // When TTS is enabled and a new assistant message arrives (not streaming), speak it
  // Pause mic during TTS to prevent feedback loop, resume after
  const lastSpokenRef = useRef<string>('')
  useEffect(() => {
    if (!ttsEnabled || !tts.isSupported) return
    const msgs = messages
    if (!msgs.length) return
    const last = msgs[msgs.length - 1]
    if (last.role !== 'assistant') return
    const text = getMessageCopyText(last)
    if (!text || text === lastSpokenRef.current) return
    lastSpokenRef.current = text
    voice.pauseForTTS()
    tts.speak(text, () => voice.resumeAfterTTS())
  }, [messages, ttsEnabled, tts, voice])

  const handleVoiceToggle = () => {
    if (voice.isListening) {
      voice.stop()
    } else {
      voice.start()
    }
  }

  const handleVoiceSend = () => {
    const text = message.trim()
    if (!text) return
    voice.stop()
    setTimeout(() => handleSend(), 50)
  }

  const handleSend = () => {
    if (!selectedSession) return
    const text = message.trim()
    if (!text && attachments.length === 0) return
    const payload = attachments.map(({ mimeType, data }) => ({
      mimeType,
      data,
      url: `data:${mimeType};base64,${data}`,
    }))
    // Cache sent images so they can render even after gateway strips data from history
    if (attachments.length > 0) {
      const existing = sentImagesRef.current.get(selectedSession) ?? []
      sentImagesRef.current.set(selectedSession, [
        ...existing,
        ...attachments.map(({ mimeType, data }) => ({ mimeType, data })),
      ])
    }
    const canSendNow = getSendMode(isStreaming, sendMutation.isPending) === 'send'
    // Clear input immediately to prevent double-send from rapid Enter/click
    setMessage('')
    setAttachments([])
    draftsRef.current[selectedSession] = { message: '', attachments: [] }
    if (canSendNow) {
      sendMutation.mutate({
        sessionKey: selectedSession,
        message: text || '(attachment)',
        attachments: payload.length ? payload : undefined,
      })
    } else {
      // Queue for sending when current run finishes
      setMessageQueue((q) => [
        ...q,
        { id: generateId(), message: text || '(attachment)', attachments: attachments.length ? [...attachments] : undefined },
      ])
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleRemoveQueued = (id: string) => {
    setMessageQueue((q) => q.filter((it) => it.id !== id))
    if (editingQueueId === id) {
      setEditingQueueId(null)
      setEditingQueueText('')
    }
  }

  const handleStartEditQueued = (item: QueuedMessage) => {
    setEditingQueueId(item.id)
    setEditingQueueText(item.message)
  }

  const handleSaveEditQueued = () => {
    if (!editingQueueId) return
    const text = editingQueueText.trim()
    setMessageQueue((q) => q.map((it) => (it.id === editingQueueId ? { ...it, message: text || it.message } : it)))
    setEditingQueueId(null)
    setEditingQueueText('')
  }

  const handleCancelEditQueued = () => {
    setEditingQueueId(null)
    setEditingQueueText('')
  }

  // Send selected prompt from dropdown to current session
  const handleSendPrompt = () => {
    if (!selectedSession || sendMutation.isPending || !selectedPromptId) return
    const body = getPromptBody(selectedPromptId)
    if (!body) return
    sendMutation.mutate({ sessionKey: selectedSession, message: body })
    setSelectedPromptId('')
  }


  // New Session: create brand new session key, set label, switch to it
  const handleCreateNewSession = (label: string) => {
    if (!selectedAgent) return
    const newKey = `agent:${selectedAgent}:${generateId()}`
    setSelectedSession(newKey)
    updateUrl(selectedAgent, newKey)
    // Set label on the new session (gateway creates it on first message or patch)
    if (label.trim()) {
      patchSessionMutation.mutate({ sessionKey: newKey, label: label.trim() })
    }
    setNewSessionLabelOpen(false)
  }
  // Prompt title for button label (desktop); fallback when prompts not loaded
  const getPromptTitle = (id: string, fallback: string): string =>
    prompts.find((p) => p.id === id)?.title?.trim() || fallback

  // Resolve prompt body by id; fallback for save-to-memory when prompts API unavailable
  const getPromptBody = (id: string): string => {
    const p = prompts.find((x) => x.id === id)
    if (p?.body?.trim()) return p.body.trim()
    if (id === PROMPT_ID_SAVE_TO_MEMORY || id === PROMPT_ID_SAVE_TO_MEMORY_AND_NEW) {
      return 'Log session and update memory. Once complete, please give me an overview of what you did and then send another message (by itself) saying only "Memory Saved".'
    }
    return ''
  }

  // Save to Memory only: send prompt body from server (fallback if not loaded)
  const handleSaveToMemoryOnly = () => {
    if (!selectedSession || sendMutation.isPending) return
    const body = getPromptBody(PROMPT_ID_SAVE_TO_MEMORY)
    if (!body) return
    sendMutation.mutate({ sessionKey: selectedSession, message: body })
  }

  // Save to Memory & New chat: send prompt, wait for "Memory Saved", then 10s then /new
  const handleSaveToMemoryAndNewChat = () => {
    if (!selectedSession || sendMutation.isPending || pendingLogAndNew) return
    const body = getPromptBody(PROMPT_ID_SAVE_TO_MEMORY_AND_NEW)
    if (!body) return
    setSaveToMemoryAlert(null)
    logAndNewRef.current.messageCountWhenSent = messages.length
    logAndNewRef.current.sessionKey = selectedSession
    if (logAndNewRef.current.timeout90s) clearTimeout(logAndNewRef.current.timeout90s)
    logAndNewRef.current.timeout90s = setTimeout(() => {
      logAndNewRef.current.timeout90s = null
      setPendingLogAndNew(false)
      setSaveToMemoryAlert(
        "Memory save did not complete: 'Memory Saved' was not received. Please try again or start a new chat manually."
      )
    }, 300_000)
    setPendingLogAndNew(true)
    sendMutation.mutate({ sessionKey: selectedSession, message: body })
  }

  // When last assistant message contains "Memory Saved", wait 10s then send /new (never send /new without it)
  useEffect(() => {
    if (!pendingLogAndNew || selectedSession !== logAndNewRef.current.sessionKey) return
    if (logAndNewRef.current.timeout10s != null) return
    const { sessionKey } = logAndNewRef.current
    if (!lastAssistantMessageHasMemorySaved(messages)) return
    if (logAndNewRef.current.timeout90s) {
      clearTimeout(logAndNewRef.current.timeout90s)
      logAndNewRef.current.timeout90s = null
    }
    logAndNewRef.current.timeout10s = setTimeout(() => {
      logAndNewRef.current.timeout10s = null
      sendMutation.mutate({ sessionKey, message: '/new' })
      queryClient.invalidateQueries({ queryKey: ['chatHistory', sessionKey] })
      setPendingLogAndNew(false)
    }, 10_000)
  }, [pendingLogAndNew, selectedSession, messages, queryClient, sendMutation])

  // Clear pending Save to Memory flow and alert when session changes or unmount
  useEffect(() => {
    setPendingLogAndNew(false)
    setSaveToMemoryAlert(null)
    if (logAndNewRef.current.timeout10s) clearTimeout(logAndNewRef.current.timeout10s)
    if (logAndNewRef.current.timeout90s) clearTimeout(logAndNewRef.current.timeout90s)
    logAndNewRef.current.timeout10s = null
    logAndNewRef.current.timeout90s = null
    return () => {
      if (logAndNewRef.current.timeout10s) clearTimeout(logAndNewRef.current.timeout10s)
      if (logAndNewRef.current.timeout90s) clearTimeout(logAndNewRef.current.timeout90s)
      logAndNewRef.current.timeout10s = null
      logAndNewRef.current.timeout90s = null
    }
  }, [selectedSession])

  // Read file as base64; reject if not image or over size limit
  const addImageFile = (file: File, name?: string) => {
    const mime = (file.type || '').toLowerCase()
    if (!ALLOWED_IMAGE_TYPES.includes(mime) && !mime.startsWith('image/')) return
    if (file.size > MAX_ATTACHMENT_BYTES) return
    const reader = new FileReader()
    reader.onload = () => {
      const data = typeof reader.result === 'string' ? reader.result.replace(/^data:[^;]+;base64,/, '') : ''
      if (!data) return
      setAttachments((prev) => {
        if (prev.length >= MAX_ATTACHMENTS) return prev
        return [...prev, { id: generateId(), mimeType: mime || 'image/png', data, name: name ?? file.name }]
      })
    }
    reader.readAsDataURL(file)
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files?.length) return
    for (let i = 0; i < files.length; i++) {
      addImageFile(files[i])
    }
    e.target.value = ''
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault()
        const file = item.getAsFile()
        if (file) addImageFile(file, 'pasted.png')
        break
      }
    }
  }

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  }

  // Threshold (px) for considering user "at bottom" of messages
  const SCROLL_BOTTOM_THRESHOLD = 80

  const checkAtBottom = () => {
    const el = messagesScrollRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= SCROLL_BOTTOM_THRESHOLD
    setIsAtBottom(atBottom)
  }

  useEffect(() => {
    const el = messagesScrollRef.current
    if (!el) return
    el.addEventListener('scroll', checkAtBottom, { passive: true })
    return () => el.removeEventListener('scroll', checkAtBottom)
  }, [selectedSession])

  // Auto-scroll to bottom when new content arrives and user was already at bottom
  useEffect(() => {
    if (!isAtBottom) return
    const el = messagesScrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [messages.length, isStreaming, isAtBottom])

  const scrollToBottom = () => {
    messagesScrollRef.current?.scrollTo({ top: messagesScrollRef.current.scrollHeight, behavior: 'smooth' })
    setIsAtBottom(true)
  }

  // Auto-grow message textarea height when content changes
  const MIN_MESSAGE_HEIGHT_PX = 40
  const MAX_MESSAGE_HEIGHT_PX = 200

  useEffect(() => {
    const el = messageInputRef.current
    if (!el) return
    el.style.height = 'auto'
    const h = Math.min(Math.max(el.scrollHeight, MIN_MESSAGE_HEIGHT_PX), MAX_MESSAGE_HEIGHT_PX)
    el.style.height = `${h}px`
    // Auto-scroll textarea to bottom so latest voice input is always visible
    el.scrollTop = el.scrollHeight
  }, [message])

  // Mobile layout: single compact row (Agent, Session, ⋯, P), ⋯ menu (New, Memory, Memory + New), P opens prompts dialog. Desktop unchanged below.
  // ── Mobile bottom sheet state ────────────────────────────────────────────
  const [configSheetOpen, setConfigSheetOpen] = useState(false)

  if (!isDesktop) {
    const agentName = selectedAgentObj?.name ?? selectedAgent ?? '—'
    const sessionName = currentSession ? getSessionDisplayName(currentSession) : 'No session'
    const modelShort = effectiveModel.split('/').pop() ?? effectiveModel ?? '—'
    const ctxPct = currentSession?.contextTokens && currentSession.tokenUsage?.total
      ? Math.round((currentSession.tokenUsage.total / currentSession.contextTokens) * 100)
      : null
    const ctxDisplay = ctxPct !== null ? ` · ${ctxPct}% ctx` : ''

    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">

        {/* ── Header: info text + action buttons ── */}
        <div className="flex-shrink-0 px-3 py-2 border-b border-border bg-bg-secondary/50 flex items-center gap-2">
          {/* Tappable info strip → opens config bottom sheet */}
          <button
            type="button"
            onClick={() => setConfigSheetOpen(true)}
            className="flex-1 min-w-0 text-left"
            aria-label="Change agent, session or model"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-medium text-text-primary truncate">{agentName}</span>
              <span className="text-text-tertiary text-sm">·</span>
              <span className="text-sm text-text-secondary truncate flex-1 min-w-0">{sessionName}</span>
            </div>
            <div className="text-xs text-text-tertiary mt-0.5 truncate">
              {modelShort}{ctxDisplay}
            </div>
          </button>

          {/* TTS toggle — header level, session setting */}
          {tts.isSupported && (
            <button
              type="button"
              onClick={() => { setTtsEnabled(v => !v); if (tts.isSpeaking) tts.stop() }}
              className={`p-2 rounded-md transition-colors touch-manipulation ${ttsEnabled ? 'text-accent-cyan bg-accent-cyan/10' : 'text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary'}`}
              title={ttsEnabled ? 'Mute voice responses' : 'Speak responses'}
              aria-label={ttsEnabled ? 'Mute TTS' : 'Enable TTS'}
            >
              {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          )}

          {/* Prompts button */}
          <button
            type="button"
            onClick={() => setMobilePromptsOpen(true)}
            disabled={!selectedSession || promptsLoading}
            className="p-2 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary disabled:opacity-40 touch-manipulation transition-colors"
            aria-label="Prompts"
            title="Send a prompt"
          >
            <BookOpen className="w-4 h-4" />
          </button>

          {/* ⋯ actions menu */}
          <div className="relative flex-shrink-0">
            <button
              type="button"
              onClick={() => setMobileMoreOpen(o => !o)}
              className="p-2 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary touch-manipulation transition-colors"
              aria-label="More actions"
              aria-expanded={mobileMoreOpen}
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {mobileMoreOpen && (
              <>
                <div className="fixed inset-0 z-40" aria-hidden onClick={() => setMobileMoreOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-50 min-w-[11rem] rounded-md border border-border bg-bg-secondary shadow-lg py-1" role="menu">
                  <button type="button" onClick={() => { setNewSessionLabelOpen(true); setMobileMoreOpen(false) }}
                    disabled={!selectedAgent || sendMutation.isPending}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-sm text-text-primary hover:bg-bg-tertiary disabled:opacity-50 touch-manipulation" role="menuitem">
                    <Plus className="w-4 h-4 shrink-0" /> New chat
                  </button>
                  <button type="button" onClick={() => { handleSaveToMemoryOnly(); setMobileMoreOpen(false) }}
                    disabled={!selectedSession || sendMutation.isPending}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-sm text-text-primary hover:bg-bg-tertiary disabled:opacity-50 touch-manipulation" role="menuitem">
                    <BookOpen className="w-4 h-4 shrink-0" /> Save to memory
                  </button>
                  <button type="button" onClick={() => { handleSaveToMemoryAndNewChat(); setMobileMoreOpen(false) }}
                    disabled={!selectedSession || sendMutation.isPending || pendingLogAndNew}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-sm text-text-primary hover:bg-bg-tertiary disabled:opacity-50 touch-manipulation" role="menuitem">
                    <BookOpen className="w-4 h-4 shrink-0" /> Memory + new chat
                  </button>
                  <button type="button" onClick={() => { setEditLabelOpen(true); setMobileMoreOpen(false) }}
                    disabled={!selectedSession || patchSessionMutation.isPending}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-sm text-text-primary hover:bg-bg-tertiary disabled:opacity-50 touch-manipulation" role="menuitem">
                    <Pencil className="w-4 h-4 shrink-0" /> Edit label
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {saveToMemoryAlert && (
          <div className="flex-shrink-0 px-3 py-1.5 bg-accent-red/10 border-b border-accent-red/20">
            <p className="text-xs text-accent-red" role="alert">{saveToMemoryAlert}</p>
          </div>
        )}

        {/* ── Messages ── */}
        <div ref={messagesScrollRef} className="flex-1 overflow-auto p-3 space-y-3 min-h-0 overflow-x-hidden">
          {!selectedSession ? (
            <div className="h-full flex items-center justify-center">
              <p className="text-text-tertiary text-sm text-center px-6">Tap the header to pick a conversation, or tap <strong>⋯</strong> → New chat.</p>
            </div>
          ) : messagesLoading ? (
            <div className="space-y-4">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton variant="circular" width={32} height={32} />
                  <Skeleton variant="rectangular" width="60%" height={40} />
                </div>
              ))}
            </div>
          ) : enrichedMessages.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <p className="text-text-tertiary text-sm">Type a message below to start.</p>
            </div>
          ) : (
            enrichedMessages.map((msg, i) => (
              <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div className={`p-1.5 rounded-lg flex-shrink-0 self-start mt-1 ${msg.role === 'user' ? 'bg-accent-cyan/20' : 'bg-bg-tertiary'}`}>
                  {msg.role === 'user'
                    ? <User className="w-3.5 h-3.5 text-accent-cyan" />
                    : <Bot className="w-3.5 h-3.5 text-accent-purple" />}
                </div>
                {/* Message bubble: block w-fit prevents inline-block overflow issues */}
                <div className={`flex-1 min-w-0 ${msg.role === 'user' ? 'flex flex-col items-end' : ''}`}>
                  <div className={`relative block w-fit max-w-full px-3 py-2 rounded-lg overflow-hidden ${
                    msg.role === 'user'
                      ? 'bg-accent-cyan text-bg-primary'
                      : 'bg-bg-tertiary text-text-primary'
                  }`}>
                    <div className="absolute top-1 right-1 z-10">
                      <CopyMessageButton text={getMessageCopyText(msg)} />
                    </div>
                    {/* Table overflow wrapper injected via CSS on parent */}
                    <div className="pr-5 min-w-0
                      [&_table]:block [&_table]:overflow-x-auto [&_table]:max-w-full
                      [&_pre]:overflow-x-auto [&_pre]:max-w-full
                      [&_img]:max-w-full">
                      {Array.isArray(msg.content)
                        ? renderMessageBlocks(msg, setExpandedImageUrl)
                        : <p className="text-sm whitespace-pre-wrap break-words">{String(msg.content ?? '')}</p>}
                    </div>
                  </div>
                  {msg.role === 'assistant' ? (
                    <AssistantMessageStats
                      message={msg}
                      agentDisplayName={(selectedAgentObj?.name || selectedAgent || '—').trim() || '—'}
                      contextTokens={currentSession?.contextTokens}
                      formatTokens={formatTokens}
                    />
                  ) : (
                    <p className="text-xs text-text-tertiary mt-0.5">{formatTime(msg.timestamp) || '—'}</p>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Thinking indicator — shows while agent is processing */}
        {isStreaming && (
          <div className="flex items-center gap-2 px-4 py-2">
            <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
            <span className="text-xs text-text-tertiary">Thinking...</span>
          </div>
        )}

        {/* Scroll to bottom strip */}
        {selectedSession && enrichedMessages.length > 0 && !isAtBottom && (
          <div className="flex-shrink-0 border-t border-border bg-bg-primary">
            <button type="button" onClick={scrollToBottom}
              className="w-full flex items-center justify-center gap-2 py-1.5 min-h-[40px] text-sm text-accent-cyan hover:bg-bg-tertiary/50 transition-colors touch-manipulation">
              <MessageSquare className="w-4 h-4" /> New messages
            </button>
          </div>
        )}

        {/* ── Input area ── */}
        <div className="flex-shrink-0 border-t border-border bg-bg-primary">
          <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple className="hidden" onChange={handleFileChange} />



          {/* Queued messages */}
          {messageQueue.length > 0 && (
            <div className="mx-3 mt-2 rounded-md border border-border bg-bg-secondary/80 overflow-hidden">
              <p className="px-2 py-1 text-xs text-text-tertiary border-b border-border">Queued ({messageQueue.length})</p>
              <ul className="max-h-20 overflow-y-auto divide-y divide-border">
                {messageQueue.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
                    {editingQueueId === item.id ? (
                      <>
                        <input type="text" value={editingQueueText} onChange={e => setEditingQueueText(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') handleSaveEditQueued(); if (e.key === 'Escape') handleCancelEditQueued() }}
                          className="flex-1 min-w-0 py-1 px-2 rounded bg-bg-tertiary border border-border text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-accent-cyan/50" autoFocus />
                        <button type="button" onClick={handleSaveEditQueued} className="p-1 rounded text-text-tertiary hover:text-text-primary" aria-label="Save"><Check className="w-4 h-4" /></button>
                        <button type="button" onClick={handleCancelEditQueued} className="p-1 rounded text-text-tertiary hover:text-text-primary" aria-label="Cancel"><X className="w-4 h-4" /></button>
                      </>
                    ) : (
                      <>
                        <span className="flex-1 min-w-0 truncate text-text-secondary">{item.message.length > 60 ? `${item.message.slice(0, 60)}…` : item.message}</span>
                        <button type="button" onClick={() => handleStartEditQueued(item)} className="p-1 rounded text-text-tertiary hover:text-text-primary" aria-label="Edit"><Pencil className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => handleRemoveQueued(item.id)} className="p-1 rounded text-text-tertiary hover:text-accent-red" aria-label="Remove"><X className="w-3.5 h-3.5" /></button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Attachments preview */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-2">
              {attachments.map(att => (
                <div key={att.id} className="relative inline-flex rounded-lg border border-border overflow-hidden bg-bg-tertiary">
                  <img src={`data:${att.mimeType};base64,${att.data}`} alt={att.name ?? 'Attachment'} className="w-12 h-12 object-cover" />
                  <button type="button" onClick={() => removeAttachment(att.id)}
                    className="absolute top-0.5 right-0.5 p-1 rounded-full bg-bg-primary/90 text-text-secondary hover:text-text-primary min-h-[24px] min-w-[24px]" aria-label="Remove">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Voice interim */}
          {voice.isListening && voice.interimTranscript && (
            <div className="mx-3 mt-2 px-3 py-1.5 rounded-md bg-accent-cyan/10 border border-accent-cyan/30 text-xs text-accent-cyan italic">
              {voice.interimTranscript}…
            </div>
          )}
          {voice.error && <div className="px-3 pt-1 text-xs text-accent-red">{voice.error}</div>}

          {/* Main input row */}
          <div className="flex gap-1.5 items-end p-3">


            <textarea
              ref={messageInputRef}
              value={message}
              onChange={e => { setMessage(e.target.value); if (voice.isListening) voice.stop() }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={voice.isListening ? 'Listening…' : isStreaming ? 'Type to queue…' : 'Message…'}
              disabled={!selectedSession}
              rows={1}
              className={`flex-1 min-w-0 min-h-[40px] resize-none py-2 px-3 rounded-md bg-bg-tertiary border text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan transition-colors disabled:opacity-50 ${voice.isListening ? 'border-accent-cyan ring-2 ring-accent-cyan/30' : 'border-border'}`}
            />

            {/* Mic always visible when supported — tap to start/stop */}
            {voice.isSupported && (
              <button type="button" onClick={handleVoiceToggle} disabled={!selectedSession}
                className={`flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md border touch-manipulation transition-colors disabled:opacity-40 ${voice.isListening ? 'border-accent-cyan bg-accent-cyan/10 text-accent-cyan animate-pulse' : 'border-border text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary'}`}
                title={voice.isListening ? 'Stop listening' : 'Voice input'}>
                <Mic className="w-4 h-4" />
              </button>
            )}
            {/* ↵ ¶ only appear when voice active */}
            {voice.isListening && (
              <>
                <button type="button" onClick={() => setMessage(prev => prev + '\n')}
                  className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md border border-border text-text-secondary hover:text-text-primary hover:bg-bg-tertiary touch-manipulation text-base font-mono" title="New line">↵</button>
                <button type="button" onClick={() => setMessage(prev => prev + '\n\n')}
                  className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md border border-border text-text-secondary hover:text-text-primary hover:bg-bg-tertiary touch-manipulation text-base font-mono" title="New paragraph">¶</button>
              </>
            )}

            {/* Paperclip — attach image */}
            <button type="button" onClick={() => fileInputRef.current?.click()}
              disabled={!selectedSession || attachments.length >= MAX_ATTACHMENTS}
              className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md border border-border text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary disabled:opacity-40 touch-manipulation transition-colors"
              aria-label="Attach image" title="Attach image">
              <Paperclip className="w-4 h-4" />
            </button>

            {/* Stop (streaming) */}
            {isStreaming && (
              <button type="button" onClick={() => abortMutation.mutate({ sessionKey: selectedSession, runId: currentRunId })}
                className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md bg-accent-red text-white hover:bg-accent-red/90 touch-manipulation" title="Stop">
                <StopCircle className="w-4 h-4" />
              </button>
            )}

            {/* Send */}
            <button type="button" onClick={voice.isListening ? handleVoiceSend : handleSend}
              disabled={!selectedSession || (!message.trim() && attachments.length === 0)}
              className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md bg-accent-cyan text-bg-primary hover:bg-accent-cyan/90 disabled:opacity-40 touch-manipulation transition-colors" title={voice.isListening ? 'Send voice' : isStreaming ? 'Queue' : 'Send'}>
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ── Config bottom sheet ── */}
        {configSheetOpen && (
          <>
            <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setConfigSheetOpen(false)} />
            <div className="fixed bottom-0 left-0 right-0 z-50 bg-bg-secondary border-t border-border rounded-t-xl p-4 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-semibold text-text-primary">Conversation settings</span>
                <button type="button" onClick={() => setConfigSheetOpen(false)} className="p-1 rounded text-text-tertiary hover:text-text-primary" aria-label="Close">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-text-tertiary">Agent</label>
                <select value={selectedAgent} onChange={e => { const v = e.target.value; setSelectedAgent(v); setSelectedSession(''); updateUrl(v, ''); setConfigSheetOpen(false) }}
                  className="w-full min-h-[44px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary">
                  {agents.map(a => <option key={a.id ?? a.name} value={a.id ?? ''}>{a.name ?? 'Unnamed'}</option>)}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-text-tertiary">Conversation</label>
                <select value={selectedSession} onChange={e => { const v = e.target.value; if (v === '') { const k = selectedAgent ? `agent:${selectedAgent}:${generateId()}` : ''; setSelectedSession(k); updateUrl(selectedAgent, k) } else { setSelectedSession(v); updateUrl(selectedAgent, v) }; setConfigSheetOpen(false) }}
                  className="w-full min-h-[44px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary">
                  <option value="">New chat</option>
                  {selectedSession && !agentSessions.some(s => s.key === selectedSession) && <option value={selectedSession}>New conversation</option>}
                  {agentSessions.map(s => <option key={s.key} value={s.key}>{getSessionDisplayName(s) || formatDateTime(s.updatedAt) || '—'}</option>)}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-text-tertiary">Model</label>
                <select value={effectiveModel} onChange={e => { const v = e.target.value; if (selectedSession && v && v !== effectiveModel) { setModelOverrideBySession(prev => ({ ...prev, [selectedSession]: v })); patchSessionMutation.mutate({ sessionKey: selectedSession, model: v }) } }}
                  disabled={!selectedSession || patchSessionMutation.isPending}
                  className="w-full min-h-[44px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary disabled:opacity-50">
                  {models.length === 0 && <option value="">No models</option>}
                  {effectiveModel && !models.some(m => m.id === effectiveModel) && <option value={effectiveModel}>{effectiveModel}</option>}
                  {models.map(m => <option key={m.id} value={m.id}>{m.name ?? m.id}</option>)}
                </select>
              </div>

              {currentSession && (
                <div className="pt-1 border-t border-border text-xs text-text-tertiary space-y-0.5">
                  {currentSession.contextTokens && currentSession.tokenUsage?.total ? (
                    <p>Context: <span className="text-text-secondary font-medium">{formatTokens(currentSession.tokenUsage.total)} / {formatTokens(currentSession.contextTokens)} tokens ({Math.round((currentSession.tokenUsage.total / currentSession.contextTokens) * 100)}%)</span></p>
                  ) : null}
                  {currentSession.updatedAt && <p>Last active: {formatDateTime(currentSession.updatedAt)}</p>}
                </div>
              )}
            </div>
          </>
        )}

        {/* Prompts modal */}
        <Modal open={mobilePromptsOpen} onClose={() => { setMobilePromptsOpen(false); setMobilePromptId('') }} title="Prompts">
          <div className="space-y-3">
            {promptsLoading ? <p className="text-sm text-text-tertiary">Loading…</p>
              : promptsError ? <p className="text-sm text-accent-red">Failed to load prompts</p>
              : prompts.length === 0 ? <p className="text-sm text-text-tertiary">No prompts</p>
              : <>
                <div className="max-h-48 overflow-y-auto rounded-md border border-border bg-bg-tertiary divide-y divide-border">
                  {prompts.map(p => (
                    <button key={p.id} type="button" onClick={() => setMobilePromptId(p.id)}
                      className={`w-full flex flex-col items-start gap-0.5 px-3 py-2.5 text-left text-sm transition-colors touch-manipulation ${mobilePromptId === p.id ? 'bg-accent-cyan/20 text-accent-cyan' : 'text-text-primary hover:bg-bg-secondary'}`}>
                      <span className="font-medium">{p.title}</span>
                      {p.description && <span className="text-xs text-text-tertiary line-clamp-2">{p.description}</span>}
                    </button>
                  ))}
                </div>
                <Button type="button" onClick={() => { if (!selectedSession || !mobilePromptId || sendMutation.isPending) return; const body = getPromptBody(mobilePromptId); if (!body) return; sendMutation.mutate({ sessionKey: selectedSession, message: body }); setMobilePromptsOpen(false); setMobilePromptId('') }} disabled={!mobilePromptId || sendMutation.isPending} className="w-full">
                  Send prompt
                </Button>
              </>}
          </div>
        </Modal>

        {/* Edit label dialog */}
        <EditSessionLabelDialog open={editLabelOpen} onClose={() => setEditLabelOpen(false)} sessionKey={selectedSession} currentLabel={currentSession?.label}
          onSave={label => patchSessionMutation.mutate({ sessionKey: selectedSession, label })} isPending={patchSessionMutation.isPending} />

        <NewSessionDialog open={newSessionLabelOpen} onClose={() => setNewSessionLabelOpen(false)}
          onCreate={handleCreateNewSession} isPending={patchSessionMutation.isPending} />

        {/* Expanded image */}
        {expandedImageUrl && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal onClick={() => setExpandedImageUrl(null)}>
            <button type="button" onClick={() => setExpandedImageUrl(null)} className="absolute top-4 right-4 p-2 rounded-full bg-bg-primary/90 text-text-primary hover:bg-bg-tertiary min-h-[44px] min-w-[44px] touch-manipulation" aria-label="Close"><X className="w-5 h-5" /></button>
            <img src={expandedImageUrl} alt="" className="max-w-full max-h-full object-contain rounded" onClick={e => e.stopPropagation()} />
          </div>
        )}
      </div>
    )
  }

  return (
    <PageContainer>
      <PageHeader
        title="Chat"
        description="Talk to your agents"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSaveToMemoryOnly}
              disabled={!selectedSession || sendMutation.isPending}
              title="Ask agent to log session and update memory"
            >
              <BookOpen className="w-4 h-4" />
              {getPromptTitle(PROMPT_ID_SAVE_TO_MEMORY, 'Save to Memory')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSaveToMemoryAndNewChat}
              disabled={!selectedSession || sendMutation.isPending || pendingLogAndNew}
              title="Ask agent to log session to memory, then start a new chat after 10s"
            >
              <BookOpen className="w-4 h-4" />
              {getPromptTitle(PROMPT_ID_SAVE_TO_MEMORY_AND_NEW, 'Save to Memory & Start a New chat')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNewSessionLabelOpen(true)}
              disabled={!selectedAgent || sendMutation.isPending}
            >
              <Plus className="w-4 h-4" />
              New Chat
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditLabelOpen(true)}
              disabled={!selectedSession || patchSessionMutation.isPending}
              title="Edit session label"
              aria-label="Edit session label"
            >
              <Pencil className="w-4 h-4" />
            </Button>
          </div>
        }
      />

      <EditSessionLabelDialog
        open={editLabelOpen}
        onClose={() => setEditLabelOpen(false)}
        sessionKey={selectedSession}
        currentLabel={currentSession?.label}
        onSave={(label) => {
          patchSessionMutation.mutate({ sessionKey: selectedSession, label })
        }}
        isPending={patchSessionMutation.isPending}
      />

      <NewSessionDialog
        open={newSessionLabelOpen}
        onClose={() => setNewSessionLabelOpen(false)}
        onCreate={handleCreateNewSession}
        isPending={patchSessionMutation.isPending}
      />

      <div className="flex gap-6 h-[calc(100vh-180px)]">
        <div className="w-64 flex-shrink-0 space-y-4">
          <Card>
            <CardContent className="p-3">
              <label className="text-xs text-text-tertiary mb-2 block">Agent</label>
              {agentsLoading ? (
                <Skeleton variant="text" />
              ) : agentsError ? (
                <p className="text-xs text-accent-red">Could not load agents. Check your connection.</p>
              ) : (
                <select
                  value={selectedAgent}
                  onChange={(e) => {
                    const v = e.target.value
                    setSelectedAgent(v)
                    setSelectedSession('')
                    updateUrl(v, '')
                  }}
                  className="w-full bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
                >
                  {agents.map((agent) => (
                    <option key={agent.id ?? agent.name} value={agent.id ?? ''}>
                      {agent.name ?? 'Unnamed'}
                    </option>
                  ))}
                </select>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3">
              <label className="text-xs text-text-tertiary mb-2 block">Model</label>
              {modelsLoading ? (
                <Skeleton variant="text" />
              ) : modelsError ? (
                <p className="text-xs text-accent-red">Could not load models.</p>
              ) : (
                <select
                  value={effectiveModel}
                  onChange={(e) => {
                    const v = e.target.value
                    if (selectedSession && v && v !== effectiveModel) {
                      setModelOverrideBySession((prev) => ({ ...prev, [selectedSession]: v }))
                      patchSessionMutation.mutate({ sessionKey: selectedSession, model: v })
                    }
                  }}
                  disabled={!selectedSession || patchSessionMutation.isPending}
                  className="w-full bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary disabled:opacity-50"
                  aria-label="Model"
                >
                  {models.length === 0 && <option value="">No models</option>}
                  {effectiveModel && !models.some((m) => m.id === effectiveModel) && (
                    <option value={effectiveModel}>{effectiveModel}</option>
                  )}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name ?? m.id}
                    </option>
                  ))}
                </select>
              )}
              {!selectedSession && (
                <p className="text-xs text-text-tertiary mt-1.5">Select a conversation to change model.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3">
              <label className="text-xs text-text-tertiary mb-2 block">Conversations</label>
              {sessionsLoading ? (
                <Skeleton variant="text" />
              ) : sessionsData?.error ? (
                <p className="text-xs text-accent-red">Could not load conversations. Check your connection.</p>
              ) : agentSessions.length === 0 ? (
                <p className="text-xs text-text-tertiary">No conversations yet. Click <strong>New chat</strong> above to start.</p>
              ) : (
                <div className="space-y-1 max-h-[280px] overflow-y-auto">
                  {agentSessions.map((session) => (
                    <button
                      key={session.key}
                      type="button"
                      onClick={() => {
                        setSelectedSession(session.key)
                        updateUrl(selectedAgent, session.key)
                      }}
                      className={`w-full text-left px-3 py-2 rounded-md text-sm transition-colors ${
                        selectedSession === session.key
                          ? 'bg-bg-tertiary text-text-primary'
                          : 'text-text-secondary hover:bg-bg-tertiary/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="truncate">{getSessionDisplayName(session)}</span>
                        <Badge variant={session.status === 'active' ? 'success' : 'default'}>
                          {session.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-text-tertiary mt-1">
                        {formatDate(session.updatedAt) || '—'}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex-1 flex flex-col min-h-0">
          <Card className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {selectedSession && (
              <div className="flex-shrink-0 px-4 py-2 border-b border-border bg-bg-secondary/50 space-y-1">
                {saveToMemoryAlert && (
                  <p className="text-xs text-accent-red font-medium" role="alert">
                    {saveToMemoryAlert}
                  </p>
                )}
                <p className="text-xs text-text-tertiary">
                  Context window
                  {currentSession ? (
                    <>
                      {' '}
                      <span className="text-text-secondary font-medium">
                        {formatTokens(currentSession.tokenUsage?.total ?? 0)}
                        {currentSession.contextTokens != null
                          ? ` / ${formatTokens(currentSession.contextTokens)}`
                          : ''}{' '}
                        tokens
                      </span>
                      {currentSession.contextTokens != null &&
                        currentSession.contextTokens > 0 && (
                          <span className="text-text-tertiary">
                            {' '}
                            (
                            {Math.round(
                              ((currentSession.tokenUsage?.total ?? 0) / currentSession.contextTokens) * 100
                            )}
                            %)
                          </span>
                        )}
                    </>
                  ) : (
                    <span className="text-text-tertiary"> —</span>
                  )}
                </p>
              </div>
            )}
            <div
              ref={messagesScrollRef}
              className="flex-1 overflow-auto p-4 space-y-4 min-h-0"
            >
              {!selectedSession ? (
                <div className="h-full flex items-center justify-center">
                  <p className="text-text-tertiary">Select a conversation or click <strong>New chat</strong> to begin.</p>
                </div>
              ) : messagesLoading ? (
                <div className="space-y-4">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className="flex gap-3">
                      <Skeleton variant="circular" width={32} height={32} />
                      <Skeleton variant="rectangular" width="60%" height={40} />
                    </div>
                  ))}
                </div>
              ) : enrichedMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center">
                  <p className="text-text-tertiary">Start a conversation — type a message below and send.</p>
                </div>
              ) : (
                enrichedMessages.map((msg, i) => (
                  <div key={i} className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                    <div className={`p-2 rounded-lg flex-shrink-0 ${msg.role === 'user' ? 'bg-accent-cyan/20' : 'bg-bg-tertiary'}`}>
                      {msg.role === 'user' ? (
                        <User className="w-4 h-4 text-accent-cyan" />
                      ) : (
                        <Bot className="w-4 h-4 text-accent-purple" />
                      )}
                    </div>
                    <div className={`flex-1 min-w-0 max-w-[70%] ${msg.role === 'user' ? 'text-right' : ''}`}>
                      <div
                        className={`relative inline-block text-left px-4 py-2 rounded-lg ${
                          msg.role === 'user'
                            ? 'bg-accent-cyan text-bg-primary'
                            : 'bg-bg-tertiary text-text-primary'
                        }`}
                      >
                        <div className="absolute top-1 right-1">
                          <CopyMessageButton text={getMessageCopyText(msg)} />
                        </div>
                        {Array.isArray(msg.content)
                          ? renderMessageBlocks(msg, setExpandedImageUrl)
                          : (
                            <p className="text-sm">{String(msg.content ?? '')}</p>
                          )}
                      </div>
                      {msg.role === 'assistant' ? (
                        <AssistantMessageStats
                          message={msg}
                          agentDisplayName={(selectedAgentObj?.name || selectedAgent || '—').trim() || '—'}
                          contextTokens={currentSession?.contextTokens}
                          formatTokens={formatTokens}
                        />
                      ) : (
                        <p className="text-xs text-text-tertiary mt-1">
                          {formatTime(msg.timestamp) || '—'}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Thinking indicator — shows while agent is processing */}
            {isStreaming && (
              <div className="flex items-center gap-2 px-4 py-2">
                <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                <span className="text-xs text-text-tertiary">Thinking...</span>
              </div>
            )}

            {/* New Messages: show when user has scrolled up; click scrolls to bottom */}
            {selectedSession && enrichedMessages.length > 0 && !isAtBottom && (
              <div className="flex-shrink-0 border-t border-border bg-bg-primary">
                <button
                  type="button"
                  onClick={scrollToBottom}
                  className="w-full flex items-center justify-center gap-2 py-2 text-sm text-accent-cyan hover:bg-bg-tertiary/50 transition-colors"
                >
                  <MessageSquare className="w-4 h-4" />
                  New messages
                </button>
              </div>
            )}

            {/* Prompts: dropdown + send (sends prompt body to current session); always show when session selected */}
            {selectedSession && (
              <div className="flex-shrink-0 px-4 py-2 border-t border-border bg-bg-secondary/30 flex flex-wrap items-center gap-2">
                <label className="text-xs text-text-tertiary sr-only">Send a prompt</label>
                <select
                  value={selectedPromptId}
                  onChange={(e) => setSelectedPromptId(e.target.value)}
                  className="min-w-0 flex-1 max-w-md min-h-[36px] rounded-md bg-bg-tertiary border border-border px-3 py-1.5 text-sm text-text-primary"
                  aria-label="Choose prompt"
                  disabled={promptsLoading}
                >
                  <option value="">
                    {promptsLoading ? 'Loading prompts…' : promptsError ? 'Failed to load prompts' : prompts.length === 0 ? 'No prompts' : 'Choose a prompt...'}
                  </option>
                  {prompts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} — {p.description || 'No description'}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleSendPrompt}
                  disabled={!selectedPromptId || sendMutation.isPending || promptsLoading}
                  title="Send selected prompt to this conversation"
                >
                  Send prompt
                </Button>
              </div>
            )}

            {/* Send row: always fixed at bottom of chat panel */}
            <div className="flex-shrink-0 p-4 border-t border-border bg-bg-primary">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                multiple
                className="hidden"
                onChange={handleFileChange}
              />
              {messageQueue.length > 0 && (
                <div className="mb-2 rounded-md border border-border bg-bg-secondary/80 overflow-hidden">
                  <p className="px-2 py-1.5 text-xs text-text-tertiary border-b border-border">Queued ({messageQueue.length})</p>
                  <ul className="max-h-24 overflow-y-auto divide-y divide-border">
                    {messageQueue.map((item) => (
                      <li key={item.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
                        {editingQueueId === item.id ? (
                          <>
                            <input
                              type="text"
                              value={editingQueueText}
                              onChange={(e) => setEditingQueueText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveEditQueued()
                                if (e.key === 'Escape') handleCancelEditQueued()
                              }}
                              className="flex-1 min-w-0 py-1 px-2 rounded bg-bg-tertiary border border-border text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-accent-cyan/50"
                              autoFocus
                            />
                            <Button type="button" variant="secondary" size="sm" onClick={handleSaveEditQueued} className="min-w-[32px] p-0" aria-label="Save edit">
                              <Check className="w-4 h-4" />
                            </Button>
                            <Button type="button" variant="secondary" size="sm" onClick={handleCancelEditQueued} className="min-w-[32px] p-0" aria-label="Cancel edit">
                              <X className="w-4 h-4" />
                            </Button>
                          </>
                        ) : (
                          <>
                            <span className="flex-1 min-w-0 truncate text-text-secondary">{item.message.length > 60 ? `${item.message.slice(0, 60)}…` : item.message}</span>
                            <button type="button" onClick={() => handleStartEditQueued(item)} className="p-1 rounded text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary" aria-label="Edit">
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => handleRemoveQueued(item.id)} className="p-1 rounded text-text-tertiary hover:text-accent-red hover:bg-bg-tertiary" aria-label="Remove from queue">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="relative inline-flex rounded-lg border border-border overflow-hidden bg-bg-tertiary"
                    >
                      <img
                        src={`data:${att.mimeType};base64,${att.data}`}
                        alt={att.name ?? 'Attachment'}
                        className="w-14 h-14 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => removeAttachment(att.id)}
                        className="absolute top-0.5 right-0.5 p-1 rounded-full bg-bg-primary/90 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary"
                        aria-label="Remove attachment"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2 items-end">
                <textarea
                  ref={messageInputRef}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  placeholder={isStreaming ? 'Type to queue (sends when reply finishes)...' : 'Type a message... (paste image to attach)'}
                  disabled={!selectedSession}
                  rows={1}
                  className="flex-1 min-w-0 min-h-[40px] resize-none py-2.5 px-3 rounded-md bg-bg-tertiary border border-border text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan transition-colors duration-150 disabled:opacity-50"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!selectedSession || attachments.length >= MAX_ATTACHMENTS}
                  title="Attach image"
                >
                  <Paperclip className="w-4 h-4" />
                </Button>
                {isStreaming && (
                  <Button
                    variant="danger"
                    onClick={() => abortMutation.mutate({ sessionKey: selectedSession, runId: currentRunId })}
                    title="Stop reply"
                  >
                    <StopCircle className="w-4 h-4" />
                  </Button>
                )}
                <Button
                  onClick={handleSend}
                  disabled={!selectedSession || (!message.trim() && attachments.length === 0)}
                  title={isStreaming ? 'Add to queue' : 'Send'}
                >
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Expanded image overlay: click thumbnail in message to open */}
      {expandedImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Expand image"
          onClick={() => setExpandedImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setExpandedImageUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-bg-primary/90 text-text-primary hover:bg-bg-tertiary"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={expandedImageUrl}
            alt=""
            className="max-w-full max-h-full object-contain rounded"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </PageContainer>
  )
}
