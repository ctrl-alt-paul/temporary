/**
 * Inline add form for a canvas section.
 * Provides a small auto-resizing textarea with confirm/cancel actions.
 */

import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { useAutoResize } from '@/hooks/useAutoResize'

interface InlineAddFormProps {
  onAdd: (text: string) => void
  onCancel: () => void
}

export function InlineAddForm({ onAdd, onCancel }: InlineAddFormProps) {
  const [text, setText] = useState('')
  const textareaRef = useAutoResize(text)

  const handleSubmit = () => {
    const trimmed = text.trim()
    if (trimmed) onAdd(trimmed)
    setText('')
  }

  return (
    <div className="flex gap-1 px-2 py-1">
      <textarea
        ref={textareaRef}
        className="flex-1 bg-bg-tertiary border border-accent-cyan/50 rounded px-2 py-1 text-xs text-text-primary focus:border-accent-cyan focus:outline-none resize-none overflow-hidden"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit() }
          if (e.key === 'Escape') onCancel()
        }}
        placeholder="Add an item…"
        rows={1}
        autoFocus
      />
      <button onClick={handleSubmit} className="text-accent-green hover:text-accent-green/80 p-0.5 self-start mt-0.5">
        <Check className="w-3.5 h-3.5" />
      </button>
      <button onClick={onCancel} className="text-text-tertiary hover:text-text-secondary p-0.5 self-start mt-0.5">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
