/**
 * TagInput — type + enter to add tags, click X to remove.
 * Used for sectors, competitors, focus areas, etc.
 */
import { useState, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface TagInputProps {
  label?: string
  tags: string[]
  onChange: (tags: string[]) => void
  placeholder?: string
  className?: string
}

export function TagInput({ label, tags, onChange, placeholder = 'Type and press Enter...', className }: TagInputProps) {
  const [input, setInput] = useState('')

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      const value = input.trim().replace(/,+$/, '')
      if (value && !tags.includes(value)) {
        onChange([...tags, value])
      }
      setInput('')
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
              className="hover:text-white transition-colors"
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
          placeholder={tags.length === 0 ? placeholder : ''}
          className="flex-1 min-w-[120px] bg-transparent text-text-primary placeholder:text-text-tertiary text-sm outline-none"
        />
      </div>
    </div>
  )
}
