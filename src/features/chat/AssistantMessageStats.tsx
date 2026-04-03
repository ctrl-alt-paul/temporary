/**
 * @module components/chat/AssistantMessageStats
 * Stats row under assistant messages: agent name, time, input/output tokens,
 * context percentage, and model badge.
 */
import { ArrowUp, ArrowDown } from 'lucide-react'
import { formatTime } from '@/services'
import type { ChatMessage } from '@/types'

/** Stats row rendered below assistant chat messages. */
export function AssistantMessageStats({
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
