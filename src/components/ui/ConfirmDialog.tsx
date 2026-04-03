/**
 * ConfirmDialog — reusable confirmation dialog with configurable variant.
 * @module components/ui/ConfirmDialog
 */
import { cn } from '@/lib/utils'

/** Props for the ConfirmDialog component. */
interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  confirmVariant?: 'danger' | 'primary'
  onConfirm: () => void
  onCancel: () => void
}

/**
 * A modal confirmation dialog that renders an overlay with confirm/cancel buttons.
 * Supports `danger` and `primary` colour variants for the confirm action.
 */
export function ConfirmDialog({ open, title, message, confirmLabel, confirmVariant, onConfirm, onCancel }: ConfirmDialogProps) {
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={onCancel} />
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="w-full max-w-sm bg-bg-secondary border border-border rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-150">
          <div className="p-5">
            <h3 className="text-sm font-semibold text-text-primary mb-1.5">{title}</h3>
            <p className="text-xs text-text-secondary leading-relaxed">{message}</p>
          </div>
          <div className="flex gap-2 px-5 pb-4">
            <button onClick={onCancel}
              className="flex-1 px-3 py-2 rounded-lg text-xs font-medium text-text-secondary bg-bg-tertiary hover:bg-bg-hover transition-colors">
              Cancel
            </button>
            <button onClick={onConfirm}
              className={cn('flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors',
                confirmVariant === 'danger' ? 'bg-accent-red/20 text-accent-red hover:bg-accent-red/30' : 'bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30'
              )}>
              {confirmLabel || 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
