/**
 * SessionViewerDialog — XL modal showing agent session messages (read-only).
 * Styled same as Chat page. Auto-scrolls, no timeout — listens for gateway events.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getChatHistory } from '@/services/ChatService'
import { gateway } from '@/services'
import { renderAssistantMarkdown } from '@/ui/markdown'
import { cn } from '@/lib/utils'
import type { ChatMessage, ContentBlock } from '@/types'
import {
  X, Bot, User, Wrench, ChevronDown, ChevronUp, Loader2,
} from 'lucide-react'

// ─── Tool Call Block (simplified from Chat.tsx) ──────────────────────

function ToolCallBlock({ block }: { block: ContentBlock }) {
  const [expanded, setExpanded] = useState(false)
  const name = block.toolName ?? 'tool'
  const hasDetails = block.input !== undefined || block.result !== undefined
  const fmt = (v: unknown) => {
    if (v === undefined || v === null) return '—'
    try { return typeof v === 'string' ? v : JSON.stringify(v, null, 2) } catch { return String(v) }
  }

  return (
    <div className="mt-2 rounded-md border border-border bg-bg-secondary/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-bg-tertiary/50 transition-colors"
      >
        <span className="flex items-center gap-2 text-accent-cyan">
          <Wrench className="w-3.5 h-3.5 shrink-0" />
          <span className="font-medium">{name}</span>
        </span>
        {hasDetails && (
          <span className="text-text-tertiary text-xs flex items-center gap-1">
            {expanded ? <>Hide <ChevronUp className="w-3 h-3" /></> : <>Details <ChevronDown className="w-3 h-3" /></>}
          </span>
        )}
      </button>
      {expanded && hasDetails && (
        <div className="px-3 py-2 border-t border-border space-y-2 text-xs font-mono text-text-secondary bg-bg-primary/50">
          {block.input !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Input</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-40 overflow-y-auto rounded p-2 bg-bg-tertiary">{fmt(block.input)}</pre>
            </div>
          )}
          {block.result !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Result</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-40 overflow-y-auto rounded p-2 bg-bg-tertiary">{fmt(block.result)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Message Rendering (matches Chat page style) ─────────────────────

function renderBlocks(msg: ChatMessage): JSX.Element[] {
  const elements: JSX.Element[] = []
  let textBuffer: string[] = []
  let key = 0

  const flush = () => {
    if (!textBuffer.length) return
    const text = textBuffer.join('\n\n')
    if (msg.role === 'assistant') {
      elements.push(
        <div
          key={`t-${key++}`}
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
          dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(text) }}
        />
      )
    } else {
      elements.push(<p key={`t-${key++}`} className="text-sm whitespace-pre-wrap break-words">{text}</p>)
    }
    textBuffer = []
  }

  for (const block of msg.content ?? []) {
    if (block.type === 'text' && block.text) {
      textBuffer.push(block.text)
    } else if (block.type === 'tool_call') {
      flush()
      elements.push(<ToolCallBlock key={`tc-${key++}`} block={block} />)
    } else if (block.type === 'image') {
      flush()
      if (block.data && block.mimeType) {
        elements.push(
          <img
            key={`img-${key++}`}
            src={`data:${block.mimeType};base64,${block.data}`}
            className="max-w-xs rounded-lg border border-border mt-2"
            alt=""
          />
        )
      } else if (block.omitted) {
        elements.push(
          <div key={`img-${key++}`} className="text-xs text-text-tertiary italic mt-1">
            [Image — {block.bytes ? `${(block.bytes / 1024).toFixed(0)}KB` : 'data stripped'}]
          </div>
        )
      }
    }
  }
  flush()
  return elements
}

// ─── Message Bubble ──────────────────────────────────────────────────

function MessageBubble({ msg }: { msg: ChatMessage }) {
  const isAssistant = msg.role === 'assistant'
  const time = msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null

  return (
    <div className={cn('flex gap-3', isAssistant ? 'items-start' : 'items-start flex-row-reverse')}>
      {/* Avatar */}
      <div className={cn(
        'w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5',
        isAssistant
          ? 'bg-accent-cyan/15 ring-1 ring-accent-cyan/30'
          : 'bg-accent-magenta/15 ring-1 ring-accent-magenta/30',
      )}>
        {isAssistant
          ? <Bot className="w-3.5 h-3.5 text-accent-cyan" />
          : <User className="w-3.5 h-3.5 text-accent-magenta" />
        }
      </div>

      {/* Content */}
      <div className={cn('max-w-[85%] space-y-1', !isAssistant && 'text-right')}>
        <div className={cn(
          'rounded-xl px-3.5 py-2.5',
          isAssistant
            ? 'bg-bg-secondary border border-border/50 rounded-tl-sm'
            : 'bg-accent-magenta/10 border border-accent-magenta/20 rounded-tr-sm',
        )}>
          {renderBlocks(msg)}
        </div>
        {/* Meta line */}
        <div className="flex items-center gap-2 px-1">
          {time && <span className="text-[9px] text-text-tertiary/50">{time}</span>}
          {isAssistant && msg.model && (
            <span className="text-[9px] text-text-tertiary/40 font-mono">{msg.model.split('/').pop()}</span>
          )}
          {isAssistant && msg.usage && (
            <span className="text-[9px] text-text-tertiary/40">
              {((msg.usage.input ?? 0) + (msg.usage.output ?? 0)).toLocaleString()} tok
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Main Dialog ─────────────────────────────────────────────────────

export function SessionViewerDialog({ sessionKey, taskTitle, onClose }: {
  sessionKey: string
  taskTitle: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const scrollRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const [autoScroll, setAutoScroll] = useState(true)

  const { data, isLoading } = useQuery({
    queryKey: ['session-viewer', sessionKey],
    queryFn: () => getChatHistory(sessionKey, 200),
    staleTime: 5_000,
  })

  const messages = data?.messages ?? []

  // Listen for gateway events to refresh
  useEffect(() => {
    const unsub = gateway.onEvent((ev: any) => {
      if (ev.event !== 'chat' || !ev.payload) return
      const p = ev.payload as any
      // Match by session key in the event
      if (p.sessionKey === sessionKey || p.session === sessionKey) {
        queryClient.invalidateQueries({ queryKey: ['session-viewer', sessionKey] })
      }
    })
    return unsub
  }, [sessionKey, queryClient])

  // Auto-scroll when messages change
  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages.length, autoScroll])

  // Detect manual scroll
  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 80)
  }, [])

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  // Check if task is still running (last message is from user or there's streaming)
  const isRunning = messages.length > 0 && messages[messages.length - 1].role === 'user'

  return (
    <div
      ref={backdropRef}
      onClick={(e) => e.target === backdropRef.current && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-5xl h-[80vh] bg-bg-primary rounded-xl border border-accent-cyan/30 shadow-[0_0_40px_rgba(0,255,255,0.1)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg-secondary/80 shrink-0">
          <div className="flex items-center gap-3">
            <Bot className="w-4 h-4 text-accent-cyan" />
            <div>
              <h2 className="text-sm font-semibold text-text-primary">{taskTitle}</h2>
              <p className="text-[10px] text-text-tertiary font-mono truncate max-w-md">{sessionKey}</p>
            </div>
            {isRunning && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent-cyan/10 border border-accent-cyan/20">
                <Loader2 className="w-3 h-3 text-accent-cyan animate-spin" />
                <span className="text-[10px] text-accent-cyan font-medium">Running</span>
              </div>
            )}
          </div>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-bg-tertiary transition-colors">
            <X className="w-4 h-4 text-text-tertiary" />
          </button>
        </div>

        {/* Messages */}
        <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4 space-y-4">
          {isLoading ? (
            <div className="flex items-center justify-center h-32 text-text-tertiary text-xs animate-pulse">
              Loading session...
            </div>
          ) : messages.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-text-tertiary text-xs">
              No messages yet
            </div>
          ) : (
            messages.map((msg, i) => <MessageBubble key={i} msg={msg} />)
          )}

          {/* Waiting indicator */}
          {isRunning && (
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 bg-accent-cyan/15 ring-1 ring-accent-cyan/30">
                <Bot className="w-3.5 h-3.5 text-accent-cyan" />
              </div>
              <div className="rounded-xl px-3.5 py-2.5 bg-bg-secondary border border-border/50 rounded-tl-sm">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 text-accent-cyan animate-spin" />
                  <span className="text-xs text-text-tertiary">Thinking...</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-border/50 bg-bg-secondary/50 flex items-center justify-between shrink-0">
          <span className="text-[10px] text-text-tertiary">
            {messages.length} message{messages.length !== 1 ? 's' : ''}
          </span>
          <span className="text-[10px] text-text-tertiary">
            Read-only session viewer
          </span>
        </div>
      </div>
    </div>
  )
}
