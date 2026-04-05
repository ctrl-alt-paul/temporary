/**
 * @module components/chat/MessageBlocks
 * Renders a chat message's content blocks — text, tool calls, and images.
 * Text blocks are concatenated per-role so markdown/tables can span multiple blocks.
 */
import type { ContentBlock, ChatMessage } from '@/types'
import { ToolCallBlock } from '@/features/chat/ToolCallBlock'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { ImageBlock } from '@/features/chat/ImageBlock'
import { CopyMessageButton } from '@/features/chat/CopyMessageButton'
import { ScheduleConfirmCard } from '@/features/chat/ScheduleConfirmCard'
import { formatToolCallForCopy } from '@/utils/chatUtils'
import { matchCommandToSession, type WatchSession } from '@/hooks/useCliWatcher'

/** Render a chat message's content blocks into JSX elements. */
export function renderMessageBlocks(
  msg: ChatMessage,
  setExpandedImageUrl: (url: string | null) => void,
  onViewSession?: (sessionId: string, isStructured: boolean) => void,
  activeSessions?: WatchSession[],
): JSX.Element[] {
  const elements: JSX.Element[] = []
  let textBuffer: string[] = []
  let keyCounter = 0

  const flushText = () => {
    if (textBuffer.length === 0) return
    let text = textBuffer.join('\n\n')

    // Check for schedule confirmation tags
    const scheduleMatch = text.match(/<!--schedule:created\s*([\s\S]*?)-->/)
    if (scheduleMatch) {
      try {
        const data = JSON.parse(scheduleMatch[1])
        elements.push(<ScheduleConfirmCard key={`schedule-${keyCounter++}`} jobs={data.jobs} />)
      } catch { /* ignore malformed JSON */ }
      text = text.replace(/<!--schedule:created[\s\S]*?-->/, '').trim()
    }

    if (text) {
      if (msg.role === 'assistant') {
        elements.push(
          <AssistantMarkdown key={`msg-text-${keyCounter++}`} text={text} />,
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
    }
    textBuffer = []
  }

  ;(msg.content ?? []).forEach((block, index) => {
    if (block.type === 'text') {
      const text = block.text ?? ''
      if (text) {
        textBuffer.push(text)
      }
      return
    }

    flushText()

    if (block.type === 'tool_call') {
      // Match exec tool calls to active CLI watch sessions by output filename
      const input = (block as ContentBlock).input
      const command = typeof input === 'object' && input !== null ? (input as Record<string, unknown>).command : undefined
      const matched = command && typeof command === 'string' && activeSessions?.length
        ? matchCommandToSession(command, activeSessions)
        : null
      elements.push(
        <ToolCallBlock
          key={`tool-${index}`}
          toolName={(block as ContentBlock).toolName ?? 'tool'}
          input={input}
          result={(block as ContentBlock).result}
          copyButton={<CopyMessageButton text={formatToolCallForCopy(block as ContentBlock)} />}
          watchSessionId={matched?.id}
          onViewSession={matched && onViewSession
            ? () => onViewSession(matched.id, matched.isStructured)
            : undefined}
        />,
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
