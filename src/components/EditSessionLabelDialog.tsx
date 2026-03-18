import { useState, useEffect } from 'react'
import { Modal, Button, Input } from '@/components/ui'

/** Dialog to set or clear the human-readable label for a session (sessions.patch label). */
interface EditSessionLabelDialogProps {
  open: boolean
  onClose: () => void
  sessionKey: string
  currentLabel: string | null | undefined
  onSave: (label: string | null) => void
  isPending?: boolean
}

export function EditSessionLabelDialog({
  open,
  onClose,
  sessionKey,
  currentLabel,
  onSave,
  isPending = false,
}: EditSessionLabelDialogProps) {
  const [value, setValue] = useState('')

  // Sync local value when dialog opens or currentLabel changes
  useEffect(() => {
    if (open) {
      setValue(typeof currentLabel === 'string' ? currentLabel : '')
    }
  }, [open, currentLabel])

  const handleSave = () => {
    const trimmed = value.trim()
    onSave(trimmed === '' ? null : trimmed)
    onClose()
  }

  const handleClear = () => {
    onSave(null)
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title="Edit session label">
      <div className="space-y-4">
        <Input
          label="Session name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Optional friendly name for this conversation"
          disabled={isPending}
          onKeyDown={(e) => e.key === 'Enter' && handleSave()}
        />
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          {currentLabel != null && (currentLabel as string) !== '' && (
            <Button variant="ghost" size="sm" onClick={handleClear} disabled={isPending}>
              Clear label
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={isPending}
          >
            Save
          </Button>
        </div>
      </div>
    </Modal>
  )
}
