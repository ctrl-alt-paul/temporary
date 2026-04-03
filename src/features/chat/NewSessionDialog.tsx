import { useState, useEffect } from 'react'
import { FormDialog } from '@/components/ui/FormDialog'
import { Input } from '@/components/ui'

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
    <FormDialog open={open} onClose={onClose} onSubmit={handleCreate} title="New conversation" submitLabel="Create" loading={isPending}>
      <Input
        label="Session label"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Give this conversation a name (optional)"
        disabled={isPending}
        onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
        autoFocus
      />
    </FormDialog>
  )
}
