/**
 * NoticeDialog — informational dialog with a variant-based icon.
 * @module components/ui/NoticeDialog
 */
import { AlertTriangle, CheckCircle2 } from 'lucide-react'

/** Props for the NoticeDialog component. */
interface NoticeDialogProps {
  open: boolean
  title: string
  message: string
  variant?: 'error' | 'success'
  onClose: () => void
}

/**
 * A modal notice dialog that displays a message with an optional
 * error or success icon. Dismissed with a single OK button.
 */
export function NoticeDialog({ open, title, message, variant, onClose }: NoticeDialogProps) {
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={onClose} />
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="w-full max-w-sm bg-bg-secondary border border-border rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-150">
          <div className="p-5">
            <div className="flex items-center gap-2 mb-1.5">
              {variant === 'error' && <AlertTriangle className="w-4 h-4 text-accent-red" />}
              {variant === 'success' && <CheckCircle2 className="w-4 h-4 text-accent-green" />}
              <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">{message}</p>
          </div>
          <div className="px-5 pb-4">
            <button onClick={onClose}
              className="w-full px-3 py-2 rounded-lg text-xs font-medium bg-bg-tertiary text-text-secondary hover:bg-bg-hover transition-colors">
              OK
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
