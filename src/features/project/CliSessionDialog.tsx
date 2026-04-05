/**
 * CliSessionDialog — viewer for CLI engine task transcripts.
 * Shows the stream-json events: assistant messages, tool calls, results.
 * Tabbed view: Summary (when complete) | Attempt 1 | Attempt 2 | ... | Live (when running)
 * Polls for new events while task is running, shows full history when complete.
 */
import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getTaskAttempts } from '@/services/TaskService'
import { getChatHistory } from '@/services/ChatService'
import { renderAssistantMarkdown } from '@/lib/markdown'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/utils'
import { useAutoScroll } from '@/hooks/useAutoScroll'
import {
  Bot, User, Wrench, Loader2, Terminal, FileText, Code2,
} from 'lucide-react'
import { ToolCallBlock } from '@/features/chat/ToolCallBlock'
import type { CliEvent, AttemptInfo, DisplayItem } from '@/types/cli'
import type { ChatMessage } from '@/types'

// ─── Tool Call Block (shared component) ─────────────────────────────

function getToolIcon(name: string): React.ReactNode {
  if (name === 'Read') return <FileText className="w-3 h-3" />
  if (name === 'Write' || name === 'Edit') return <Code2 className="w-3 h-3" />
  if (name === 'Bash') return <Terminal className="w-3 h-3" />
  return <Wrench className="w-3 h-3" />
}

function getToolSummary(input?: Record<string, unknown>): string {
  if (!input) return ''
  const raw = (input.command as string) || (input.file_path as string) || (input.path as string) || (input.content ? '(content)' : '')
  return raw ? String(raw).slice(0, 80) : ''
}

// ─── Format events into displayable items ────────────────────────────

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
  const { scrollRef, handleScroll } = useAutoScroll(items.length)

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
            return <ToolCallBlock key={i} toolName={item.toolName!} input={item.toolInput} icon={getToolIcon(item.toolName!)} summary={getToolSummary(item.toolInput)} compact />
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

// ─── Gateway (OC) session content ────────────────────────────────────

function GatewayContent({ sessionKey, isLive }: { sessionKey: string; isLive?: boolean }) {
  const { data, isLoading } = useQuery({
    queryKey: ['gateway-session', sessionKey],
    queryFn: () => getChatHistory(sessionKey, 200),
    refetchInterval: isLive ? 3000 : false,
    staleTime: isLive ? 2000 : 30_000,
  })

  const messages: ChatMessage[] = data?.messages ?? []
  const { scrollRef, handleScroll } = useAutoScroll(messages.length)

  return (
    <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
      {isLoading ? (
        <div className="flex items-center justify-center h-32 text-text-tertiary text-xs animate-pulse">
          Loading session history...
        </div>
      ) : messages.length === 0 ? (
        <div className="flex items-center justify-center h-32 text-text-tertiary text-xs">
          {isLive ? 'Waiting for gateway output...' : 'No session history available'}
        </div>
      ) : (
        messages.map((msg, i) => {
          const isAssistant = msg.role === 'assistant'
          return (
            <div key={i} className={cn('flex gap-2.5 items-start', !isAssistant && 'flex-row-reverse')}>
              <div className={cn(
                'w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5',
                isAssistant ? 'bg-accent-cyan/15 ring-1 ring-accent-cyan/30' : 'bg-accent-magenta/15 ring-1 ring-accent-magenta/30',
              )}>
                {isAssistant ? <Bot className="w-3 h-3 text-accent-cyan" /> : <User className="w-3 h-3 text-accent-magenta" />}
              </div>
              <div className={cn(
                'rounded-xl px-3 py-2 border border-border/50 max-w-[90%]',
                isAssistant ? 'bg-bg-secondary rounded-tl-sm' : 'bg-accent-magenta/5 rounded-tr-sm',
              )}>
                {msg.content?.map((block, j) => {
                  if (block.type === 'text' && block.text) {
                    return isAssistant
                      ? <AssistantMarkdown key={j} text={block.text} />
                      : <p key={j} className="text-sm whitespace-pre-wrap break-words">{block.text}</p>
                  }
                  if (block.type === 'tool_call') {
                    return <ToolCallBlock key={j} toolName={block.toolName ?? 'tool'} input={block.input} result={block.result} />
                  }
                  return null
                })}
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}

// ─── Summary tab content ─────────────────────────────────────────────

function SummaryContent({ attempts, departmentId }: { attempts: AttemptInfo[]; departmentId?: string }) {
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
              {departmentId === 'engineering'
                ? (att.attempt === 1 ? ' — Initial Build' : ' — Validation Fix')
                : (att.attempt === 1 ? '' : ` — Retry ${att.attempt - 1}`)}
            </span>
            <div className="flex items-center gap-2 text-[10px] text-text-tertiary">
              <span>${att.cost_usd?.toFixed(4)}</span>
              <span className={att.status === 'completed' ? 'text-accent-green' : 'text-accent-red'}>
                {att.status === 'completed' ? '✓ Passed' : '✗ Failed'}
              </span>
            </div>
          </div>
          {/* TODO: migrate to AssistantMarkdown — variant too different (smaller text, font-semibold, cn()) */}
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

// ─── Watch session transcript (fetches from /api/cli-watch/) ────────

function WatchTranscriptContent({ watchSessionId, isLive }: { watchSessionId: string; isLive?: boolean }) {
  const { data, isLoading } = useQuery({
    queryKey: ['cli-watch-transcript', watchSessionId],
    queryFn: async () => {
      const res = await fetch(`/api/cli-watch/${watchSessionId}/transcript`)
      if (!res.ok) return { events: [], isActive: false }
      return res.json()
    },
    refetchInterval: isLive ? 2000 : false,
    staleTime: isLive ? 1000 : 30_000,
  })

  const events: CliEvent[] = data?.events ?? []
  const items = eventsToDisplayItems(events)
  const { scrollRef, handleScroll } = useAutoScroll(items.length)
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
            return <ToolCallBlock key={i} toolName={item.toolName!} input={item.toolInput} icon={getToolIcon(item.toolName!)} summary={getToolSummary(item.toolInput)} compact />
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

// ─── Main Dialog ─────────────────────────────────────────────────────

export function CliSessionDialog({ taskId, taskTitle, attempt, isRunning, onClose, departmentId, watchSessionId, isLive }: {
  taskId?: string
  taskTitle?: string
  attempt?: number
  isRunning?: boolean
  onClose: () => void
  departmentId?: string
  watchSessionId?: string
  isLive?: boolean
}) {
  // ─── Watch session mode (from chat exec tool calls) ─────────────
  if (watchSessionId) {
    const watchTitle = taskTitle || 'CLI Session'
    return (
      <Modal open onClose={onClose} title={watchTitle} size="xl" className="bg-bg-primary border-accent-yellow/30 shadow-[0_0_40px_rgba(234,179,8,0.1)]">
        {/* Sub-header */}
        <div className="flex items-center gap-3 -mt-2 mb-2 shrink-0">
          {isLive && (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent-yellow/10 border border-accent-yellow/20 shrink-0">
              <Loader2 className="w-3 h-3 text-accent-yellow animate-spin" />
              <span className="text-[10px] text-accent-yellow font-medium">Live</span>
            </div>
          )}
        </div>
        {/* Single tab */}
        <div className="flex items-center gap-0 -mx-4 border-b border-border/50 bg-bg-secondary/30 px-2 shrink-0">
          <button type="button" className="px-3 py-1.5 text-[11px] font-medium border-b-2 border-accent-yellow text-accent-yellow shrink-0">
            {isLive ? 'Live Session' : 'Session'}
          </button>
        </div>
        <WatchTranscriptContent watchSessionId={watchSessionId} isLive={isLive} />
        {/* Footer */}
        <div className="px-4 py-2 -mx-4 -mb-4 border-t border-border/50 bg-bg-secondary/50 flex items-center justify-end shrink-0 mt-2">
          <span className="text-[10px] text-text-tertiary font-mono">{watchSessionId}</span>
        </div>
      </Modal>
    )
  }

  // ─── Standard task transcript mode ─────────────────────────────────
  // Fetch attempt history
  const attemptsQuery = useQuery({
    queryKey: ['task-attempts-dialog', taskId],
    queryFn: async () => {
      try { return await getTaskAttempts(taskId!) } catch { return { attempts: [] } }
    },
    enabled: !!taskId,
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

  const totalCost = attempts.reduce((s, a) => s + (a.cost_usd || 0), 0)

  const modalTitle = `${taskTitle || 'Task'} — CLI Engine`

  return (
    <Modal open onClose={onClose} title={modalTitle} size="xl" className="bg-bg-primary border-accent-yellow/30 shadow-[0_0_40px_rgba(234,179,8,0.1)]">
      {/* Sub-header: attempts + running indicator */}
      <div className="flex items-center gap-3 -mt-2 mb-2 shrink-0">
        <p className="text-[10px] text-text-tertiary font-mono">
          {attempts.length} attempt{attempts.length !== 1 ? 's' : ''} · ${totalCost.toFixed(4)}
        </p>
        {isRunning && (
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent-yellow/10 border border-accent-yellow/20 shrink-0">
            <Loader2 className="w-3 h-3 text-accent-yellow animate-spin" />
            <span className="text-[10px] text-accent-yellow font-medium">Running</span>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-0 -mx-4 border-b border-border/50 bg-bg-secondary/30 px-2 overflow-x-auto shrink-0">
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
        <SummaryContent attempts={attempts} departmentId={departmentId} />
      ) : (() => {
        const currentAttempt = attempts.find(a => a.attempt === activeTab)
        const sessionKey = currentAttempt?.session_key
        const isGateway = sessionKey && !sessionKey.startsWith('cli:')
        const isLiveAttempt = isRunning && activeTab === latestAttempt
        return isGateway ? (
          <GatewayContent sessionKey={sessionKey} isLive={isLiveAttempt} />
        ) : (
          <TranscriptContent
            taskId={taskId!}
            attempt={typeof activeTab === 'number' ? activeTab : (attempt || 1)}
            isLive={isLiveAttempt}
          />
        )
      })()}

      {/* Footer */}
      <div className="px-4 py-2 -mx-4 -mb-4 border-t border-border/50 bg-bg-secondary/50 flex items-center justify-between shrink-0 mt-2">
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
    </Modal>
  )
}
