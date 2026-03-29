/**
 * CliSessionDialog — viewer for CLI engine task transcripts.
 * Shows the stream-json events: assistant messages, tool calls, results.
 * Tabbed view: Summary (when complete) | Attempt 1 | Attempt 2 | ... | Live (when running)
 * Polls for new events while task is running, shows full history when complete.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { renderAssistantMarkdown } from '@/ui/markdown'
import { cn } from '@/lib/utils'
import {
  X, Bot, Wrench, ChevronDown, ChevronUp, Loader2, Terminal, FileText, Code2,
} from 'lucide-react'

interface CliEvent {
  type: string
  subtype?: string
  message?: {
    role?: string
    content?: Array<{
      type: string
      text?: string
      name?: string
      input?: Record<string, unknown>
      id?: string
    }>
    model?: string
    usage?: Record<string, number>
  }
  result?: string
  total_cost_usd?: number
  duration_ms?: number
  session_id?: string
  is_error?: boolean
  [key: string]: unknown
}

interface AttemptInfo {
  attempt: number
  status: string
  cost_usd: number
  tokens_output: number
  result_text: string | null
  session_key: string
}

// ─── Tool Call Block ─────────────────────────────────────────────────

function ToolBlock({ name, input }: { name: string; input?: Record<string, unknown> }) {
  const [expanded, setExpanded] = useState(false)
  const summary = input
    ? (input.command as string) || (input.file_path as string) || (input.path as string) || (input.content ? '(content)' : '')
    : ''

  const icon = name === 'Read' ? <FileText className="w-3 h-3" />
    : name === 'Write' || name === 'Edit' ? <Code2 className="w-3 h-3" />
    : name === 'Bash' ? <Terminal className="w-3 h-3" />
    : <Wrench className="w-3 h-3" />

  return (
    <div className="rounded-md border border-border/50 bg-bg-tertiary/30 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-[11px] hover:bg-bg-tertiary/50 transition-colors"
      >
        <span className="text-accent-cyan shrink-0">{icon}</span>
        <span className="font-medium text-accent-cyan">{name}</span>
        {summary && <span className="text-text-tertiary truncate flex-1 font-mono text-[10px]">{String(summary).slice(0, 80)}</span>}
        {input && (
          <span className="text-text-quaternary shrink-0">
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </span>
        )}
      </button>
      {expanded && input && (
        <div className="px-2.5 py-2 border-t border-border/30 text-[10px] font-mono text-text-secondary bg-bg-primary/50 max-h-40 overflow-y-auto">
          <pre className="whitespace-pre-wrap break-all">{JSON.stringify(input, null, 2)}</pre>
        </div>
      )}
    </div>
  )
}

// ─── Format events into displayable items ────────────────────────────

interface DisplayItem {
  type: 'assistant' | 'tool' | 'result' | 'system'
  text?: string
  html?: string
  toolName?: string
  toolInput?: Record<string, unknown>
  model?: string
  cost?: number
  duration?: number
}

function eventsToDisplayItems(events: CliEvent[]): DisplayItem[] {
  const items: DisplayItem[] = []

  for (const event of events) {
    if (event.type === 'system' && event.subtype === 'init') {
      items.push({ type: 'system', text: `Session started · ${event.model || 'unknown model'}` })
      continue
    }

    if (event.type === 'assistant' && event.message?.content) {
      for (const block of event.message.content) {
        if (block.type === 'text' && block.text) {
          items.push({ type: 'assistant', html: renderAssistantMarkdown(block.text), model: event.message.model })
        } else if (block.type === 'tool_use' && block.name) {
          items.push({ type: 'tool', toolName: block.name, toolInput: block.input as Record<string, unknown> })
        }
      }
      continue
    }

    if (event.type === 'result') {
      items.push({
        type: 'result',
        text: event.is_error ? `Error: ${event.result}` : 'Task complete',
        cost: event.total_cost_usd ?? undefined,
        duration: event.duration_ms ?? undefined,
      })
      continue
    }
  }

  return items
}

// ─── Transcript tab content ──────────────────────────────────────────

function TranscriptContent({ taskId, attempt, isLive }: { taskId: string; attempt: number; isLive?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [autoScroll, setAutoScroll] = useState(true)

  const { data, isLoading } = useQuery({
    queryKey: ['cli-transcript', taskId, attempt],
    queryFn: async () => {
      const res = await fetch(`/api/tasks/${taskId}/transcript?attempt=${attempt}`)
      if (!res.ok) return { events: [] }
      return res.json()
    },
    refetchInterval: isLive ? 2000 : false,
    staleTime: isLive ? 1000 : 30_000,
  })

  const events: CliEvent[] = data?.events ?? []
  const items = eventsToDisplayItems(events)

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [items.length, autoScroll])

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 80)
  }, [])

  const resultItem = items.find(i => i.type === 'result')

  return (
    <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
      {isLoading ? (
        <div className="flex items-center justify-center h-32 text-text-tertiary text-xs animate-pulse">
          Loading transcript...
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-center justify-center h-32 text-text-tertiary text-xs">
          {isLive ? 'Waiting for CLI output...' : 'No transcript available'}
        </div>
      ) : (
        items.map((item, i) => {
          if (item.type === 'system') {
            return (
              <div key={i} className="text-center">
                <span className="text-[10px] text-text-quaternary">{item.text}</span>
              </div>
            )
          }

          if (item.type === 'tool') {
            return <ToolBlock key={i} name={item.toolName!} input={item.toolInput} />
          }

          if (item.type === 'assistant') {
            return (
              <div key={i} className="flex gap-2.5 items-start">
                <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 bg-accent-yellow/15 ring-1 ring-accent-yellow/30">
                  <Bot className="w-3 h-3 text-accent-yellow" />
                </div>
                <div className={cn(
                  'rounded-xl px-3 py-2 bg-bg-secondary border border-border/50 rounded-tl-sm max-w-[90%]',
                  'text-sm leading-[1.35] whitespace-normal break-words',
                  '[&_strong]:font-bold [&_em]:italic',
                  '[&_p+p]:mt-2 [&_p+ul]:mt-2 [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5',
                  '[&_code]:font-mono [&_code]:text-[0.78rem] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded-md [&_code]:bg-bg-tertiary [&_code]:border [&_code]:border-border',
                  '[&_pre]:bg-bg-tertiary [&_pre]:rounded-md [&_pre]:p-3 [&_pre_code]:text-xs',
                )}
                  dangerouslySetInnerHTML={{ __html: item.html! }}
                />
              </div>
            )
          }

          if (item.type === 'result') {
            const costStr = item.cost ? `$${item.cost.toFixed(4)}` : ''
            const durStr = item.duration ? `${(item.duration / 1000).toFixed(1)}s` : ''
            return (
              <div key={i} className="text-center py-2">
                <span className={cn(
                  'text-[11px] font-medium px-3 py-1 rounded-full',
                  item.text?.startsWith('Error')
                    ? 'text-accent-red bg-accent-red/10 border border-accent-red/20'
                    : 'text-accent-green bg-accent-green/10 border border-accent-green/20'
                )}>
                  {item.text} {costStr && `· ${costStr}`} {durStr && `· ${durStr}`}
                </span>
              </div>
            )
          }

          return null
        })
      )}

      {/* Running indicator */}
      {isLive && items.length > 0 && !resultItem && (
        <div className="flex gap-2.5 items-start">
          <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-accent-yellow/15 ring-1 ring-accent-yellow/30">
            <Bot className="w-3 h-3 text-accent-yellow" />
          </div>
          <div className="rounded-xl px-3 py-2 bg-bg-secondary border border-border/50 rounded-tl-sm">
            <div className="flex items-center gap-2">
              <Loader2 className="w-3 h-3 text-accent-yellow animate-spin" />
              <span className="text-xs text-text-tertiary">Working...</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Summary tab content ─────────────────────────────────────────────

function SummaryContent({ attempts }: { attempts: AttemptInfo[] }) {
  const totalCost = attempts.reduce((s, a) => s + (a.cost_usd || 0), 0)
  const totalTokens = attempts.reduce((s, a) => s + (a.tokens_output || 0), 0)

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
      {/* Stats bar */}
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-tertiary">
        <span>{attempts.length} attempt{attempts.length !== 1 ? 's' : ''}</span>
        <span>${totalCost.toFixed(4)}</span>
        <span>{totalTokens.toLocaleString()} output tokens</span>
      </div>

      {/* Each attempt summary */}
      {attempts.map(att => (
        <div key={att.attempt} className={cn(
          'rounded-lg border p-3 space-y-1.5',
          att.status === 'completed' ? 'border-accent-green/20 bg-accent-green/5' : 'border-accent-red/20 bg-accent-red/5'
        )}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-text-primary">
              Attempt {att.attempt}
              {att.attempt === 1 ? ' — Initial Build' : ' — Validation Fix'}
            </span>
            <div className="flex items-center gap-2 text-[10px] text-text-tertiary">
              <span>${att.cost_usd?.toFixed(4)}</span>
              <span className={att.status === 'completed' ? 'text-accent-green' : 'text-accent-red'}>
                {att.status === 'completed' ? '✓ Passed' : '✗ Failed'}
              </span>
            </div>
          </div>
          {att.result_text && (
            <div
              className={cn(
                'text-[12px] text-text-secondary leading-relaxed whitespace-normal break-words',
                '[&_strong]:font-semibold [&_strong]:text-text-primary',
                '[&_p+p]:mt-1.5 [&_ul]:list-disc [&_ul]:ml-4 [&_ol]:list-decimal [&_ol]:ml-4',
                '[&_code]:font-mono [&_code]:text-[10px] [&_code]:px-1 [&_code]:rounded [&_code]:bg-bg-tertiary [&_code]:border [&_code]:border-border/50',
                '[&_pre]:bg-bg-tertiary [&_pre]:rounded-md [&_pre]:p-2 [&_pre]:mt-1 [&_pre_code]:text-[10px]',
              )}
              dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(att.result_text) }}
            />
          )}
          {!att.result_text && (
            <p className="text-[11px] text-text-quaternary italic">No output text recorded</p>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Main Dialog ─────────────────────────────────────────────────────

export function CliSessionDialog({ taskId, taskTitle, attempt, isRunning, onClose }: {
  taskId: string
  taskTitle: string
  attempt?: number
  isRunning?: boolean
  onClose: () => void
}) {
  const backdropRef = useRef<HTMLDivElement>(null)

  // Fetch attempt history
  const attemptsQuery = useQuery({
    queryKey: ['task-attempts-dialog', taskId],
    queryFn: async () => {
      const res = await fetch(`/api/tasks/${taskId}/attempts`)
      if (!res.ok) return { attempts: [] }
      return res.json()
    },
    staleTime: isRunning ? 5000 : 30_000,
    refetchInterval: isRunning ? 5000 : false,
  })
  const attempts: AttemptInfo[] = attemptsQuery.data?.attempts ?? []
  const hasMultipleAttempts = attempts.length > 1
  const latestAttempt = attempts.length > 0 ? attempts[attempts.length - 1].attempt : (attempt || 1)

  // Default tab: summary if complete + multiple attempts, otherwise latest attempt (live or single)
  const defaultTab = (!isRunning && hasMultipleAttempts) ? 'summary' : latestAttempt
  const [activeTab, setActiveTab] = useState<'summary' | number>(defaultTab)

  // If task starts running, switch to latest attempt
  useEffect(() => {
    if (isRunning) setActiveTab(latestAttempt)
  }, [isRunning, latestAttempt])

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const totalCost = attempts.reduce((s, a) => s + (a.cost_usd || 0), 0)

  return (
    <div
      ref={backdropRef}
      onClick={(e) => e.target === backdropRef.current && onClose()}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-5xl h-[95dvh] sm:h-[80vh] bg-bg-primary rounded-t-xl sm:rounded-xl border border-accent-yellow/30 shadow-[0_0_40px_rgba(234,179,8,0.1)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg-secondary/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Terminal className="w-4 h-4 text-accent-yellow shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-text-primary">{taskTitle}</h2>
                <span className="text-[10px] text-accent-yellow/70 font-medium px-1.5 py-0.5 rounded bg-accent-yellow/10 border border-accent-yellow/20">
                  CLI Engine
                </span>
              </div>
              <p className="text-[10px] text-text-tertiary font-mono mt-0.5">
                {attempts.length} attempt{attempts.length !== 1 ? 's' : ''} · ${totalCost.toFixed(4)}
              </p>
            </div>
            {isRunning && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent-yellow/10 border border-accent-yellow/20 shrink-0">
                <Loader2 className="w-3 h-3 text-accent-yellow animate-spin" />
                <span className="text-[10px] text-accent-yellow font-medium">Running</span>
              </div>
            )}
          </div>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-bg-tertiary transition-colors shrink-0 ml-2">
            <X className="w-4 h-4 text-text-tertiary" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-0 border-b border-border/50 bg-bg-secondary/30 px-2 overflow-x-auto shrink-0">
          {/* Summary tab — only when complete with multiple attempts */}
          {!isRunning && hasMultipleAttempts && (
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={cn(
                'px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors shrink-0',
                activeTab === 'summary'
                  ? 'border-accent-cyan text-accent-cyan'
                  : 'border-transparent text-text-tertiary hover:text-text-secondary'
              )}
            >Summary</button>
          )}
          {/* Attempt tabs */}
          {attempts.map(a => (
            <button
              key={a.attempt}
              type="button"
              onClick={() => setActiveTab(a.attempt)}
              className={cn(
                'px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors shrink-0 flex items-center gap-1',
                activeTab === a.attempt
                  ? 'border-accent-yellow text-accent-yellow'
                  : 'border-transparent text-text-tertiary hover:text-text-secondary'
              )}
            >
              {isRunning && a.attempt === latestAttempt ? 'Live' : `Attempt ${a.attempt}`}
              {a.status === 'completed' && <span className="text-accent-green text-[9px]">✓</span>}
              {a.status === 'failed' && <span className="text-accent-red text-[9px]">✗</span>}
              {a.status === 'running' && <Loader2 className="w-2.5 h-2.5 text-accent-yellow animate-spin" />}
              {a.cost_usd > 0 && <span className="text-text-quaternary text-[9px]">${a.cost_usd.toFixed(2)}</span>}
            </button>
          ))}
          {/* Fallback tab when no attempts yet */}
          {attempts.length === 0 && (
            <button
              type="button"
              className="px-3 py-1.5 text-[11px] font-medium border-b-2 border-accent-yellow text-accent-yellow shrink-0"
            >{isRunning ? 'Live' : 'Session'}</button>
          )}
        </div>

        {/* Content */}
        {activeTab === 'summary' ? (
          <SummaryContent attempts={attempts} />
        ) : (
          <TranscriptContent
            taskId={taskId}
            attempt={typeof activeTab === 'number' ? activeTab : (attempt || 1)}
            isLive={isRunning && activeTab === latestAttempt}
          />
        )}

        {/* Footer */}
        <div className="px-4 py-2 border-t border-border/50 bg-bg-secondary/50 flex items-center justify-between shrink-0">
          <span className="text-[10px] text-text-tertiary">
            {activeTab === 'summary'
              ? `${attempts.length} attempts · ${attempts.reduce((s, a) => s + (a.tokens_output || 0), 0).toLocaleString()} output tokens`
              : (() => {
                  const att = attempts.find(a => a.attempt === activeTab)
                  return att ? `Attempt ${att.attempt} · ${att.tokens_output?.toLocaleString() || 0} output tokens` : ''
                })()
            }
          </span>
          <span className="text-[10px] text-text-tertiary">
            ${totalCost.toFixed(4)} total
          </span>
        </div>
      </div>
    </div>
  )
}
