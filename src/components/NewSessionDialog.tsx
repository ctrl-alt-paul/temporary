import { useState, useEffect } from 'react'
import { Modal, Button, Input } from '@/components/ui'

/** Dialog to create a new session with an optional label. */
interface NewSessionDialogProps {
  open: boolean
  onClose: () => void
  onCreate: (label: string) => void
  isPending?: boolean
}

export function NewSessionDialog({
  open,
  onClose,
  onCreate,
  isPending = false,
}: NewSessionDialogProps) {
  const [value, setValue] = useState('')

  // Reset when dialog opens
  useEffect(() => {
    if (open) setValue('')
  }, [open])

  const handleCreate = () => {
    onCreate(value.trim())
  }

  return (
    <Modal open={open} onClose={onClose} title="New conversation">
      <div className="space-y-4">
        <Input
          label="Session label"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Give this conversation a name (optional)"
          disabled={isPending}
          onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
          autoFocus
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleCreate}
            disabled={isPending}
          >
            Create
          </Button>
        </div>
      </div>
    </Modal>
  )
}
