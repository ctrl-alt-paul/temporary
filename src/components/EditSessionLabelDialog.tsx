import { useState, useEffect } from 'react'
import { FormDialog } from '@/components/ui/FormDialog'
import { Button, Input } from '@/components/ui'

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
    <FormDialog open={open} onClose={onClose} onSubmit={handleSave} title="Edit session label" loading={isPending}>
      <Input
        label="Session name"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Optional friendly name for this conversation"
        disabled={isPending}
        onKeyDown={(e) => e.key === 'Enter' && handleSave()}
      />
      {currentLabel != null && (currentLabel as string) !== '' && (
        <div className="flex justify-start">
          <Button variant="ghost" size="sm" onClick={handleClear} disabled={isPending}>
            Clear label
          </Button>
        </div>
      )}
    </FormDialog>
  )
}
