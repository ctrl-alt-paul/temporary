/**
 * Dex HQ chat panel — dual-transport (WebSocket for OC Gateway, SSE for CLI).
 * Message rendering, streaming indicator, input bar, session resume.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.3, docs/dex/10g-chat-core.md
 *
 * TODO(10g): Full implementation — WS/SSE transport, message send/receive,
 * context injection, streaming text, message queue.
 */
import { useRef, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MessageSquare, Loader2 } from 'lucide-react'
import { EmptyState } from '@/components/ui'
import { cn } from '@/lib/utils'
import { listMessages } from '@/services/DexHqService'
import type { DexSession, DexMessage } from '@/types/dex'

interface Props {
  session: DexSession | null
  className?: string
}

export function ChatPanel({ session, className }: Props) {
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['dex-messages', session?.id],
    queryFn: () => listMessages(session!.id),
    enabled: !!session?.id,
    refetchInterval: 5_000,
  })

  const messages = data?.messages ?? []

  // Auto-scroll on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  return (
    <div className={cn('flex flex-col min-h-0 overflow-hidden border-r border-border', className)}>
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {!session ? (
          <div className="h-full flex items-center justify-center">
            <EmptyState message="Select a session to start chatting" />
          </div>
        ) : isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        ) : messages.length === 0 ? (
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
          messages.map(msg => <DexMessageBubble key={msg.id} message={msg} />)
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input area — placeholder, full implementation in 10g */}
      {session && (
        <div className="shrink-0 border-t border-border bg-bg-primary p-3">
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Message Dex... (full input bar coming in 10g)"
              disabled
              className="flex-1 py-2 px-3 rounded-md bg-bg-tertiary border border-border text-sm text-text-primary placeholder:text-text-tertiary disabled:opacity-50"
            />
          </div>
        </div>
      )}
    </div>
  )
}

/** Single message bubble. */
function DexMessageBubble({ message }: { message: DexMessage }) {
  const isCeo = message.role === 'ceo'
  const isSystem = message.role === 'system'

  if (isSystem) {
    return (
      <div className="text-center">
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
        <div className="whitespace-pre-wrap break-words">{message.body}</div>
        <div className="text-[10px] text-text-tertiary/50 mt-1">
          {new Date(message.created_at).toLocaleTimeString()}
        </div>
      </div>
    </div>
  )
}
