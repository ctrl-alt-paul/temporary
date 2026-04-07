/**
 * TagInput — type + enter/comma to add tags, click X to remove.
 * Used for sectors, competitors, focus areas, etc.
 */
import { useState, type KeyboardEvent } from 'react'
import { X, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useViewportClass } from '@/hooks/useMediaQuery'

interface TagInputProps {
  label?: string
  tags: string[]
  onChange: (tags: string[]) => void
  placeholder?: string
  className?: string
}

export function TagInput({ label, tags, onChange, placeholder = 'Type and press Enter...', className }: TagInputProps) {
  const [input, setInput] = useState('')
  const viewportClass = useViewportClass()
  const isDesktop = viewportClass === 'desktop'

  function commitInput() {
    const value = input.trim().replace(/,+$/, '')
    if (value && !tags.includes(value)) {
      onChange([...tags, value])
    }
    setInput('')
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      commitInput()
    } else if (e.key === 'Backspace' && input === '' && tags.length > 0) {
      onChange(tags.slice(0, -1))
    }
  }

  function removeTag(index: number) {
    onChange(tags.filter((_, i) => i !== index))
  }

  return (
    <div className={cn('space-y-1.5', className)}>
      {label && <label className="block text-sm text-text-secondary">{label}</label>}
      <div className="flex flex-wrap gap-1.5 p-2 min-h-[44px] rounded-md bg-bg-tertiary border border-border focus-within:ring-2 focus-within:ring-accent-cyan/50 focus-within:border-accent-cyan transition-colors">
        {tags.map((tag, i) => (
          <span
            key={`${tag}-${i}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-cyan/15 text-accent-cyan text-xs font-medium"
          >
            {tag}
            <button
              type="button"
              onClick={() => removeTag(i)}
              className="hover:text-white transition-colors min-h-[24px] min-w-[24px] flex items-center justify-center"
              aria-label={`Remove ${tag}`}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => { if (!isDesktop && input.trim()) commitInput() }}
          placeholder={tags.length === 0 ? placeholder : ''}
          className="flex-1 min-w-[120px] min-h-[32px] bg-transparent text-text-primary placeholder:text-text-tertiary text-sm outline-none"
        />
        {!isDesktop && (
          <button
            type="button"
            onClick={commitInput}
            className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-md bg-accent-cyan/10 text-accent-cyan text-xs font-medium hover:bg-accent-cyan/15 transition-colors"
          >
            <Plus size={14} />
            Add
          </button>
        )}
      </div>
    </div>
  )
}
