// Reusable Modal + form footer wrapper for simple input dialogs.

import { Modal } from './Modal'
import { Button } from './Button'
import { useViewportClass } from '@/hooks/useMediaQuery'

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
  const viewportClass = useViewportClass()
  const isDesktop = viewportClass === 'desktop'

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        {children}
        <div className={isDesktop ? 'flex justify-end gap-2 pt-2' : 'flex flex-col-reverse gap-2 pt-2'}>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={loading} className={!isDesktop ? 'w-full' : ''}>
            {cancelLabel}
          </Button>
          <Button variant="primary" size="sm" onClick={onSubmit} disabled={loading || disabled} className={!isDesktop ? 'w-full' : ''}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
