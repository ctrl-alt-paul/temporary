/**
 * Textarea — dark-themed textarea matching the Input component style.
 */
import { forwardRef, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  error?: string
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, id, ...props }, ref) => {
    const textareaId = id || label?.toLowerCase().replace(/\s+/g, '-')

    return (
      <div className="space-y-1.5">
        {label && (
          <label htmlFor={textareaId} className="block text-sm text-text-secondary">
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          className={cn(
            'w-full px-3 py-2.5 rounded-lg bg-bg-tertiary border border-border',
            'text-text-primary text-sm placeholder:text-text-tertiary',
            'focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan',
            'transition-colors min-h-[80px] resize-none',
            error && 'border-accent-red focus:ring-accent-red/50 focus:border-accent-red',
            className,
          )}
          {...props}
        />
        {error && <p className="text-xs text-accent-red">{error}</p>}
      </div>
    )
  }
)

Textarea.displayName = 'Textarea'
