/**
 * @module components/chat/MessageBlocks
 * Renders a chat message's content blocks — text, tool calls, and images.
 * Text blocks are concatenated per-role so markdown/tables can span multiple blocks.
 */
import type { ContentBlock, ChatMessage } from '@/types'
import { ToolCallBlock } from '@/components/chat/ToolCallBlock'
import { AssistantMarkdown } from '@/components/chat/AssistantMarkdown'
import { ImageBlock } from '@/components/chat/ImageBlock'
import { CopyMessageButton } from '@/components/chat/CopyMessageButton'
import { formatToolCallForCopy } from '@/utils/chatUtils'

/** Render a chat message's content blocks into JSX elements. */
export function renderMessageBlocks(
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
      elements.push(
        <ToolCallBlock
          key={`tool-${index}`}
          toolName={(block as ContentBlock).toolName ?? 'tool'}
          input={(block as ContentBlock).input}
          result={(block as ContentBlock).result}
          copyButton={<CopyMessageButton text={formatToolCallForCopy(block as ContentBlock)} />}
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
