/**
 * InputDialog — reusable prompt dialog with a textarea input.
 * @module components/ui/InputDialog
 */
import { useState } from 'react'
import { cn } from '@/lib/utils'

/** Props for the InputDialog component. */
interface InputDialogProps {
  open: boolean
  title: string
  placeholder?: string
  submitLabel?: string
  submitVariant?: 'danger' | 'primary'
  minLength?: number
  onSubmit: (value: string) => void
  onCancel: () => void
}

/**
 * A modal dialog with a textarea input for collecting user text.
 * Validates against an optional minimum length before enabling submit.
 */
export function InputDialog({ open, title, placeholder, submitLabel, submitVariant, minLength, onSubmit, onCancel }: InputDialogProps) {
  const [value, setValue] = useState('')
  const valid = value.trim().length >= (minLength || 1)

  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={onCancel} />
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="w-full max-w-sm bg-bg-secondary border border-border rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-150">
          <div className="p-5">
            <h3 className="text-sm font-semibold text-text-primary mb-3">{title}</h3>
            <textarea value={value} onChange={e => setValue(e.target.value)} rows={3}
              placeholder={placeholder} autoFocus
              className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50 resize-none" />
          </div>
          <div className="flex gap-2 px-5 pb-4">
            <button onClick={() => { setValue(''); onCancel() }}
              className="flex-1 px-3 py-2 rounded-lg text-xs font-medium text-text-secondary bg-bg-tertiary hover:bg-bg-hover transition-colors">
              Cancel
            </button>
            <button onClick={() => { if (valid) { onSubmit(value.trim()); setValue('') } }} disabled={!valid}
              className={cn('flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40',
                submitVariant === 'danger' ? 'bg-accent-red/20 text-accent-red hover:bg-accent-red/30' : 'bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30'
              )}>
              {submitLabel || 'Submit'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
