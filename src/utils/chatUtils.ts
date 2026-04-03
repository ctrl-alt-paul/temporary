/**
 * @module utils/chatUtils
 * Shared chat utility functions used by Chat, ProjectChat, and IdeasLab pages.
 */
import type { ContentBlock, ChatMessage } from '@/types'

/** Extract plain/markdown text from a ChatMessage's content blocks for clipboard copy. */
export function getMessageCopyText(msg: ChatMessage): string {
  if (!Array.isArray(msg.content)) return String(msg.content ?? '')
  return (msg.content as ContentBlock[])
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text ?? '')
    .join('\n\n')
}

/** Format a tool call block as readable text for clipboard copy. */
export function formatToolCallForCopy(block: ContentBlock): string {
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

/** Extract assistant text from a gateway chat event's payload.message. */
export function extractTextFromEventMessage(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null
  const msg = message as Record<string, unknown>
  if (Array.isArray(msg.content)) {
    const parts = (msg.content as Array<Record<string, unknown>>)
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text as string)
    if (parts.length > 0) return parts.join('\n')
  }
  if (typeof msg.text === 'string' && (msg.text as string).trim()) return msg.text as string
  if (typeof msg.content === 'string' && (msg.content as string).trim()) return msg.content as string
  return null
}

/**
 * Enrich messages with cached image data for user messages where the gateway
 * stripped base64 data from history.
 */
export function enrichMessagesWithImages(
  messages: ChatMessage[],
  sessionId: string,
  imageCache: Map<string, Array<{ mimeType: string; data: string }>>,
): ChatMessage[] {
  const cache = imageCache.get(sessionId)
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
}
