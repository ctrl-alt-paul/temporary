/**
 * ChatInputBar — shared input bar used by Chat and IdeasLab.
 *
 * Features:
 * - Textarea with auto-grow
 * - Mic button (voice-to-text) when supported
 * - Interim transcript display while listening
 * - Voice error display
 * - Optional extra buttons slot (before send) for stop, paperclip, etc.
 * - Send button with optional loading spinner
 */
import { useRef, useEffect, type ReactNode, type KeyboardEvent } from 'react'
import { Send, Loader2, Mic } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { VoiceInputState } from '@/hooks/useVoiceInput'

export interface ChatInputBarProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  disabled?: boolean
  sending?: boolean
  placeholder?: string
  voice?: VoiceInputState
  onVoiceToggle?: () => void
  onVoiceSend?: () => void
  /** Extra buttons rendered between mic and send (e.g. stop, paperclip) */
  extraButtons?: ReactNode
}

export function ChatInputBar({
  value,
  onChange,
  onSend,
  disabled = false,
  sending = false,
  placeholder,
  voice,
  onVoiceToggle,
  onVoiceSend,
  extraButtons,
}: ChatInputBarProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [value])

  // Scroll to bottom on voice input (latest text visible)
  useEffect(() => {
    const el = textareaRef.current
    if (el && voice?.isListening) {
      el.scrollTop = el.scrollHeight
    }
  }, [value, voice?.isListening])

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (voice?.isListening) {
        onVoiceSend?.()
      } else {
        onSend()
      }
    }
  }

  const resolvedPlaceholder =
    placeholder ??
    (voice?.isListening ? 'Listening…' : sending ? 'Processing…' : "What's on your mind?")

  const handleVoiceToggleOrDefault = onVoiceToggle ?? (() => {
    if (voice?.isListening) voice.stop()
    else voice?.start()
  })

  return (
    <div className="border-t border-border bg-bg-secondary shrink-0">
      {/* Voice interim transcript */}
      {voice?.isListening && voice.interimTranscript && (
        <div className="mx-3 mt-2 px-3 py-1.5 rounded-md bg-accent-cyan/10 border border-accent-cyan/30 text-xs text-accent-cyan italic">
          {voice.interimTranscript}…
        </div>
      )}
      {/* Voice error */}
      {voice?.error && (
        <div className="px-3 pt-1 text-xs text-accent-red">{voice.error}</div>
      )}

      {/* Input row */}
      <div className="flex gap-1.5 items-end p-3">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={e => {
            onChange(e.target.value)
            if (voice?.isListening) voice.stop()
          }}
          onKeyDown={handleKeyDown}
          placeholder={resolvedPlaceholder}
          disabled={disabled}
          rows={1}
          className={cn(
            'flex-1 min-w-0 min-h-[40px] resize-none py-2 px-3 rounded-md bg-bg-tertiary border text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan transition-colors disabled:opacity-50',
            voice?.isListening
              ? 'border-accent-cyan ring-2 ring-accent-cyan/30'
              : 'border-border'
          )}
        />

        {/* Mic */}
        {voice?.isSupported && (
          <>
            <button
              type="button"
              onClick={handleVoiceToggleOrDefault}
              disabled={disabled}
              title={voice.isListening ? 'Stop listening' : 'Voice input'}
              className={cn(
                'flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md border touch-manipulation transition-colors disabled:opacity-40',
                voice.isListening
                  ? 'border-accent-cyan bg-accent-cyan/10 text-accent-cyan animate-pulse'
                  : 'border-border text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary'
              )}
            >
              <Mic className="w-4 h-4" />
            </button>
            {/* Newline helpers — only when listening */}
            {voice.isListening && (
              <>
                <button
                  type="button"
                  onClick={() => onChange(value + '\n')}
                  className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md border border-border text-text-secondary hover:text-text-primary hover:bg-bg-tertiary touch-manipulation text-base font-mono"
                  title="New line"
                >↵</button>
                <button
                  type="button"
                  onClick={() => onChange(value + '\n\n')}
                  className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md border border-border text-text-secondary hover:text-text-primary hover:bg-bg-tertiary touch-manipulation text-base font-mono"
                  title="New paragraph"
                >¶</button>
              </>
            )}
          </>
        )}

        {/* Caller-supplied extras (stop button, paperclip, etc.) */}
        {extraButtons}

        {/* Send */}
        <button
          type="button"
          onClick={voice?.isListening ? (onVoiceSend ?? onSend) : onSend}
          disabled={disabled || sending || (!value.trim() && !voice?.isListening)}
          title={voice?.isListening ? 'Send voice' : 'Send'}
          className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-md bg-accent-cyan text-bg-primary hover:bg-accent-cyan/90 disabled:opacity-40 touch-manipulation transition-colors"
        >
          {sending
            ? <Loader2 className="w-4 h-4 animate-spin" />
            : <Send className="w-4 h-4" />
          }
        </button>
      </div>
    </div>
  )
}
