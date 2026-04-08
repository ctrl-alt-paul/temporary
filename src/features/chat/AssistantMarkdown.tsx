// Shared wrapper for rendering AI-generated markdown with consistent Tailwind styling.
// Deduplicates the chat-assistant-content class string used across 5+ pages/dialogs.

import { renderAssistantMarkdown } from '@/lib/markdown'

const BASE_CLASSES =
  'chat-assistant-content min-w-0 max-w-full text-sm leading-[1.35] whitespace-normal break-words ' +
  '[&_strong]:font-bold [&_em]:italic ' +
  '[&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-3 [&_ol+p]:mt-3 [&_p+p]:mt-3 ' +
  '[&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5 ' +
  '[&_li]:mt-1 ' +
  '[&_code]:font-mono [&_code]:text-[0.78rem] ' +
  '[&_code]:inline-flex [&_code]:items-center ' +
  '[&_code]:max-w-full [&_code]:break-words ' +
  '[&_code]:px-2 [&_code]:py-0.5 [&_code]:rounded-md ' +
  '[&_code]:text-text-primary [&_code]:border [&_code]:border-border ' +
  '[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:p-3 ' +
  '[&_pre_code]:block [&_pre_code]:max-w-full [&_pre_code]:whitespace-pre-wrap [&_pre_code]:break-words [&_pre_code]:text-xs ' +
  '[&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:mt-2 ' +
  '[&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border ' +
  '[&_th]:px-3 [&_td]:px-3 [&_th]:py-1 [&_td]:py-1 ' +
  '[&_th]:align-top [&_td]:align-top ' +
  '[&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-sm [&_h3]:font-semibold ' +
  '[&_blockquote]:border-l-2 [&_blockquote]:border-accent-cyan/40 [&_blockquote]:pl-3 [&_blockquote]:text-text-secondary ' +
  '[&_a]:break-all'

const BG_TERTIARY = '[&_code]:bg-bg-tertiary [&_pre]:bg-bg-tertiary'
const BG_SECONDARY = '[&_code]:bg-bg-secondary [&_pre]:bg-bg-secondary'

/** Full Tailwind class string for assistant markdown. Exported for edge cases needing only the classes. */
export const ASSISTANT_MARKDOWN_CLASS = `${BASE_CLASSES} ${BG_TERTIARY}`

interface AssistantMarkdownProps {
  text: string
  /** Background variant for code/pre blocks. 'tertiary' (default) for Chat/SessionViewer, 'secondary' for ProjectChat/IdeasLab. */
  variant?: 'tertiary' | 'secondary'
  className?: string
}

/**
 * Renders AI-generated markdown with the canonical assistant styling.
 * Wraps `renderAssistantMarkdown()` with the shared Tailwind class string.
 */
export function AssistantMarkdown({ text, variant = 'tertiary', className }: AssistantMarkdownProps) {
  const html = renderAssistantMarkdown(text)
  const bg = variant === 'secondary' ? BG_SECONDARY : BG_TERTIARY
  const cls = `${BASE_CLASSES} ${bg}${className ? ' ' + className : ''}`
  return (
    <div
      className={cls}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
