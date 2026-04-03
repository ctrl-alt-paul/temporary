// Reusable Modal + form footer wrapper for simple input dialogs.

import { Modal } from './Modal'
import { Button } from './Button'

interface FormDialogProps {
  open: boolean
  onClose: () => void
  onSubmit: () => void
  title: string
  submitLabel?: string
  cancelLabel?: string
  loading?: boolean
  disabled?: boolean
  children: React.ReactNode
}

/** Modal dialog with Cancel / Submit footer. Slot children between title and footer. */
export function FormDialog({
  open, onClose, onSubmit, title,
  submitLabel = 'Save', cancelLabel = 'Cancel',
  loading = false, disabled = false, children,
}: FormDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        {children}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant="primary" size="sm" onClick={onSubmit} disabled={loading || disabled}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
