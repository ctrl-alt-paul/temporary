/**
 * Dex HQ chat panel — dual-transport (WebSocket for OC Gateway, SSE for CLI).
 * Full message rendering, streaming indicator, input bar with send/queue,
 * header engine/model selectors, session resume support.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.3, docs/dex/10g-chat-core.md
 * @module features/dex/components/ChatPanel
 */
import { useRef, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquare, Loader2, Send, StopCircle, X, Settings } from 'lucide-react'
import { Button } from '@/components/ui'
import { Modal } from '@/components/ui/Modal'
import { ProjectSettingsPanel } from '@/features/project/settings/ProjectSettingsPanel'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { useChatDraft } from '@/hooks/useChatDraft'
import { listMessages, updateSession } from '@/services/DexHqService'
import { getEngineModels } from '@/services/ProjectService'
import { listModels } from '@/services/ModelService'
import { useDexChat } from '@/features/dex/hooks/useDexChat'
import { useDexSettings } from '@/features/dex/hooks/useDexSettings'
import { ChatToolbar } from './ChatToolbar'
import { sleepDex, stopDex, listApprovals, approveApproval } from '@/services/DexHqService'
import { fetchJson } from '@/services/apiClient'
import type { DexSession, DexMessage } from '@/types/dex'
import type { EngineModelsMap } from '@/types/project'

const ENGINES = ['openclaw', 'claude-code', 'codex', 'cursor'] as const

interface Props {
  session: DexSession | null
  className?: string
  /** Prompt text inserted from the Guide panel. */
  pendingInsert?: string | null
  /** Called after the insert is consumed. */
  onInsertConsumed?: () => void
}

export function ChatPanel({ session, className, pendingInsert, onInsertConsumed }: Props) {
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()
  const settings = useDexSettings()
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // Persist unsent drafts per session so navigating away + back doesn't
  // lose the CEO's in-progress message (Gloworm bug 16 — project chat
  // already has this via useChatDraft; Dex HQ was missing it).
  const draftKey = session?.id ? `dex:${session.id}` : ''
  const { draft: input, setDraft: setInput, saveDraft: saveDraftNow } = useChatDraft(draftKey)
  // P2c — project-settings modal, opened via the gear icon in the header.
  // Guarded on project-scoped sessions only (session.type === 'project'
  // && session.project_id). Opening the modal is orthogonal to chat
  // streaming — the messages query keyed on session.id keeps polling.
  const [showProjectSettings, setShowProjectSettings] = useState(false)

  const chat = useDexChat(session)

  // Message data
  const { data, isLoading } = useQuery({
    queryKey: ['dex-messages', session?.id],
    queryFn: () => listMessages(session!.id),
    enabled: !!session?.id,
    refetchInterval: chat.streaming ? 2000 : 5000,
  })
  const messages = data?.messages ?? []

  // Consume pending insert from Guide panel
  useEffect(() => {
    if (pendingInsert) {
      setInput(pendingInsert)
      onInsertConsumed?.()
      inputRef.current?.focus()
    }
  }, [pendingInsert, onInsertConsumed])

  // Engine/model for header dropdowns
  const currentEngine = session?.engine ?? settings.get('dex_chat_engine', 'openclaw') as string
  const currentModel = session?.model ?? settings.get('dex_chat_model', null) as string | null

  const { data: engineModels } = useQuery<EngineModelsMap>({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })
  const { data: gatewayModels } = useQuery({
    queryKey: ['gateway-models'],
    queryFn: async () => { const { models } = await listModels(); return models },
    staleTime: 60_000,
    enabled: currentEngine === 'openclaw',
  })
  const modelOptions = currentEngine === 'openclaw'
    ? (gatewayModels ?? []).map(m => ({ id: m.id, label: m.name || m.id }))
    : (engineModels?.[currentEngine] ?? []).map(m => ({ id: m.id, label: m.label || m.id }))

  // Auto-scroll on new messages or streaming
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, chat.streamingText])

  // Projects list for toolbar @Project picker
  const { data: projectsData } = useQuery({
    queryKey: ['dex-projects'],
    queryFn: () => fetchJson<{ projects: { id: string; name: string }[] }>('/dex/read/projects'),
    staleTime: 30_000,
  })
  const projects = projectsData?.projects ?? []

  /** Intercept /commands before sending to Dex. */
  const handleCommand = async (cmd: string, arg?: string) => {
    try {
      if (cmd === 'approve-all') {
        if (!confirm('Approve all pending approvals?')) return
        const { approvals } = await listApprovals('pending')
        for (const a of approvals) await approveApproval(a.id)
        queryClient.invalidateQueries({ queryKey: ['dex-approvals'] })
      } else if (cmd === 'sleep') {
        const minutes = arg === '30m' ? 30 : arg === '1h' ? 60 : arg === '2h' ? 120 : arg === '4h' ? 240 : 60
        await sleepDex(minutes)
      } else if (cmd === 'stop-all') {
        if (!confirm('STOP all running work?')) return
        await stopDex('hard')
      }
    } catch (err) {
      console.error('[ChatPanel] Command failed:', err)
    }
  }

  // Handle send — intercept /commands
  const handleSend = () => {
    const text = input.trim()
    if (!text) return
    setInput('')
    // Flush the empty-string draft immediately so a fast reload doesn't
    // resurrect what was just sent.
    saveDraftNow().catch(() => {})

    // Client-side command interception
    if (text.startsWith('/approve-all')) { handleCommand('approve-all'); return }
    if (text.startsWith('/stop-all') || text.startsWith('/stop_all')) { handleCommand('stop-all'); return }
    if (text.startsWith('/sleep')) { handleCommand('sleep', text.replace('/sleep', '').trim()); return }
    if (text.startsWith('/pause') || text.startsWith('/resume')) {
      // These pass through to Dex as messages — Dex handles via toolbelt
    }

    chat.send(text)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (isDesktop && !e.shiftKey) {
        e.preventDefault()
        handleSend()
      } else if (e.metaKey || e.ctrlKey) {
        e.preventDefault()
        handleSend()
      }
    }
  }

  const handleEngineChange = async (eng: string) => {
    if (!session) return
    try {
      await updateSession(session.id, { engine: eng })
      queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
    } catch (err) {
      console.error('[ChatPanel] Engine change failed:', err)
    }
  }

  const handleModelChange = async (mod: string) => {
    if (!session) return
    try {
      await updateSession(session.id, { model: mod || undefined })
      queryClient.invalidateQueries({ queryKey: ['dex-sessions'] })
    } catch (err) {
      console.error('[ChatPanel] Model change failed:', err)
    }
  }

  return (
    <div className={cn('flex flex-col min-h-0 overflow-hidden border-r border-border', className)}>
      {/* Header — engine/model selectors */}
      {session && isDesktop && (
        <div className="shrink-0 flex items-center gap-2 px-4 py-2 border-b border-border bg-bg-secondary/50">
          <select
            value={currentEngine}
            onChange={e => handleEngineChange(e.target.value)}
            className="text-[10px] bg-bg-primary border border-border rounded px-1.5 py-0.5 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30 max-w-[110px]"
            title="Chat engine"
          >
            {ENGINES.map(e => <option key={e} value={e}>{e === 'openclaw' ? 'OC Gateway' : e}</option>)}
          </select>
          <select
            value={currentModel ?? ''}
            onChange={e => handleModelChange(e.target.value)}
            className="text-[10px] bg-bg-primary border border-border rounded px-1.5 py-0.5 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30 max-w-[130px]"
            title="Model"
          >
            <option value="">Default model</option>
            {modelOptions.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          {currentEngine !== 'openclaw' && (
            <span className="text-[10px] text-text-tertiary ml-auto">
              {session.cli_session_id ? 'resumable session' : 'new CLI session'}
            </span>
          )}
          {session.type === 'project' && session.project_id && (
            <button
              type="button"
              onClick={() => setShowProjectSettings(true)}
              title="Project settings"
              aria-label="Open project settings"
              className={cn(
                'inline-flex items-center justify-center w-7 h-7 rounded border border-border bg-bg-primary text-text-tertiary hover:text-accent-cyan hover:border-accent-cyan/40 transition-colors focus:outline-none focus:ring-1 focus:ring-accent-cyan/30',
                currentEngine === 'openclaw' && 'ml-auto',
              )}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* P2c — project settings panel (mounted via gear icon above) */}
      {showProjectSettings && session?.project_id && (
        <Modal
          open
          onClose={() => setShowProjectSettings(false)}
          className="max-w-6xl h-[85dvh] flex flex-col"
        >
          <ProjectSettingsPanel
            projectId={session.project_id}
            onClose={() => setShowProjectSettings(false)}
          />
        </Modal>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {!session ? (
          <div className="h-full flex items-center justify-center">
            <p className="text-sm text-text-tertiary">Select a session to start chatting</p>
          </div>
        ) : isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        ) : messages.length === 0 && !chat.streaming ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-12 h-12 rounded-full bg-accent-cyan/10 flex items-center justify-center mb-4">
              <MessageSquare className="w-6 h-6 text-accent-cyan" />
            </div>
            <p className="text-text-secondary text-sm font-medium">Dex is watching</p>
            <p className="text-text-tertiary text-xs mt-1 max-w-xs">
              All systems nominal. Ask a question or check the canvas for activity.
            </p>
          </div>
        ) : (
          <>
            {messages.map(msg => <DexMessageBubble key={msg.id} message={msg} />)}

            {/* Streaming response */}
            {chat.streaming && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-xl px-4 py-2.5 bg-bg-tertiary border border-border">
                  {chat.streamingText ? (
                    <AssistantMarkdown text={chat.streamingText} variant="secondary" />
                  ) : (
                    <div className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                      <span className="text-xs text-text-tertiary">Dex is thinking...</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Queued messages */}
            {chat.queue.length > 0 && (
              <div className="space-y-1.5">
                {chat.queue.map(q => (
                  <div key={q.id} className="flex justify-end items-center gap-1">
                    <div className="max-w-[85%] rounded-xl px-4 py-2 text-sm bg-accent-cyan/5 border border-accent-cyan/10 text-text-tertiary opacity-60">
                      <div className="whitespace-pre-wrap break-words">{q.text}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => chat.removeQueued(q.id)}
                      className="text-text-tertiary hover:text-accent-red p-0.5 shrink-0"
                      title="Remove queued message"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <div className="text-[10px] text-text-tertiary text-center">Queued — will send when Dex finishes</div>
              </div>
            )}
          </>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Toolbar + Input area */}
      {session && (
        <div className="shrink-0 border-t border-border bg-bg-primary">
          <ChatToolbar
            projects={projects}
            onInsert={(text) => setInput(prev => prev + text)}
            onCommand={handleCommand}
          />
          <div className="flex gap-2 items-end px-3 pb-3">
            <textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={isDesktop
                ? (chat.streaming ? 'Message… (Enter = queue)' : 'Message Dex… (Enter = send, Shift+Enter = newline)')
                : 'Message Dex…'}
              rows={1}
              className="flex-1 w-full min-w-0 max-w-full min-h-[40px] max-h-[120px] resize-none overflow-x-hidden whitespace-pre-wrap break-words py-2.5 px-3 rounded-md bg-bg-tertiary border border-border text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan transition-colors"
            />
            {chat.streaming && (
              <Button variant="danger" size="sm" onClick={chat.abort} title="Stop">
                <StopCircle className="w-4 h-4" />
              </Button>
            )}
            <Button
              onClick={handleSend}
              disabled={!input.trim()}
              title={chat.streaming ? 'Queue' : 'Send'}
              size="sm"
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Single message bubble — CEO right-aligned, Dex left-aligned, system centred. */
function DexMessageBubble({ message }: { message: DexMessage }) {
  const isCeo = message.role === 'ceo'
  const isSystem = message.role === 'system'
  const meta = message.meta_json ? (() => { try { return JSON.parse(message.meta_json) } catch { return null } })() : null

  if (isSystem) {
    return (
      <div className="text-center py-1">
        <span className="text-[11px] text-text-tertiary">{message.body}</span>
      </div>
    )
  }

  return (
    <div className={cn('flex', isCeo ? 'justify-end' : 'justify-start')}>
      <div className={cn(
        'max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed',
        isCeo
          ? 'bg-accent-cyan/10 border border-accent-cyan/20 text-text-primary'
          : 'bg-bg-tertiary border border-border text-text-primary'
      )}>
        {isCeo ? (
          <div className="whitespace-pre-wrap break-words">{message.body}</div>
        ) : (
          <AssistantMarkdown text={message.body} variant="secondary" />
        )}
        {!isCeo && meta?.cost && (
          <div className="flex items-center gap-2 mt-1 text-[10px] text-text-tertiary/50">
            {meta.cost && <span>${meta.cost.toFixed(4)}</span>}
            {meta.engine && <span>{meta.engine}</span>}
          </div>
        )}
        <div className="text-[10px] text-text-tertiary/40 mt-0.5">
          {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    </div>
  )
}
