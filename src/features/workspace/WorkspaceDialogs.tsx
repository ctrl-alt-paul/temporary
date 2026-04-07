/**
 * WorkspaceDialogs — confirmation/input dialogs for workspace mutating operations:
 * new file, new folder, rename, and delete confirmation.
 * @module features/workspace/WorkspaceDialogs
 */
import { useState, useCallback, useEffect } from 'react'
import { Modal } from '@/components/ui/Modal'
import { AlertTriangle, FilePlus, FolderPlus, Pencil, AlertCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Shared input dialog ────────────────────────────────────────────

interface InputDialogProps {
  open: boolean
  onClose: () => void
  title: string
  icon: React.ReactNode
  placeholder: string
  initialValue?: string
  submitLabel: string
  submitColor?: string
  onSubmit: (value: string) => Promise<void>
}

function InputDialog({ open, onClose, title, icon, placeholder, initialValue = '', submitLabel, submitColor = 'accent-cyan', onSubmit }: InputDialogProps) {
  const [value, setValue] = useState(initialValue)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => { if (open) { setValue(initialValue); setError(null) } }, [open, initialValue])

  const handleSubmit = useCallback(async () => {
    if (!value.trim()) { setError('Name is required'); return }
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(value.trim())
      onClose()
    } catch (err: any) {
      setError(err.message ?? 'Operation failed')
    } finally {
      setSubmitting(false)
    }
  }, [value, onSubmit, onClose])

  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 text-text-secondary text-xs">
          {icon}
          <span>Enter the name below</span>
        </div>
        <input
          autoFocus
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleSubmit() }}
          placeholder={placeholder}
          className="w-full px-3 py-2 rounded-md bg-bg-tertiary border border-border/50 text-text-primary text-sm outline-none focus:border-accent-cyan/50 transition-colors"
        />
        {error && <p className="text-accent-red text-xs">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-50',
              `bg-${submitColor}/20 text-${submitColor} hover:bg-${submitColor}/30`,
            )}
            style={{ backgroundColor: `var(--tw-${submitColor})` }}
          >
            {submitting ? 'Working...' : submitLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ─── New File Dialog ────────────────────────────────────────────────

interface NewFileDialogProps {
  open: boolean
  onClose: () => void
  basePath: string
  onSubmit: (fullPath: string) => Promise<void>
}

export function NewFileDialog({ open, onClose, basePath, onSubmit }: NewFileDialogProps) {
  return (
    <InputDialog
      open={open}
      onClose={onClose}
      title="New File"
      icon={<FilePlus className="w-4 h-4 text-accent-green" />}
      placeholder="filename.txt"
      submitLabel="Create File"
      onSubmit={async (name) => {
        const path = basePath ? `${basePath}/${name}` : name
        await onSubmit(path)
      }}
    />
  )
}

// ─── New Folder Dialog ──────────────────────────────────────────────

interface NewFolderDialogProps {
  open: boolean
  onClose: () => void
  basePath: string
  onSubmit: (fullPath: string) => Promise<void>
}

export function NewFolderDialog({ open, onClose, basePath, onSubmit }: NewFolderDialogProps) {
  return (
    <InputDialog
      open={open}
      onClose={onClose}
      title="New Folder"
      icon={<FolderPlus className="w-4 h-4 text-accent-purple" />}
      placeholder="folder-name"
      submitLabel="Create Folder"
      onSubmit={async (name) => {
        const path = basePath ? `${basePath}/${name}` : name
        await onSubmit(path)
      }}
    />
  )
}

// ─── Rename Dialog ──────────────────────────────────────────────────

interface RenameDialogProps {
  open: boolean
  onClose: () => void
  currentPath: string
  onSubmit: (oldPath: string, newPath: string) => Promise<void>
}

export function RenameDialog({ open, onClose, currentPath, onSubmit }: RenameDialogProps) {
  const currentName = currentPath.split('/').pop() ?? ''
  const parentPath = currentPath.split('/').slice(0, -1).join('/')

  return (
    <InputDialog
      open={open}
      onClose={onClose}
      title="Rename"
      icon={<Pencil className="w-4 h-4 text-accent-blue" />}
      placeholder="new-name"
      initialValue={currentName}
      submitLabel="Rename"
      onSubmit={async (newName) => {
        const newPath = parentPath ? `${parentPath}/${newName}` : newName
        await onSubmit(currentPath, newPath)
      }}
    />
  )
}

// ─── Delete Confirmation Dialog ─────────────────────────────────────

interface DeleteDialogProps {
  open: boolean
  onClose: () => void
  targetPath: string
  targetType: 'file' | 'dir'
  onConfirm: (path: string) => Promise<void>
}

export function DeleteDialog({ open, onClose, targetPath, targetType, onConfirm }: DeleteDialogProps) {
  const [confirming, setConfirming] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const targetName = targetPath.split('/').pop() ?? targetPath
  const requireType = targetType === 'dir'

  useEffect(() => { if (open) { setConfirmText(''); setError(null) } }, [open])

  const handleConfirm = useCallback(async () => {
    if (requireType && confirmText !== 'DELETE') {
      setError('Type DELETE to confirm')
      return
    }
    setConfirming(true)
    setError(null)
    try {
      await onConfirm(targetPath)
      onClose()
    } catch (err: any) {
      setError(err.message ?? 'Delete failed')
    } finally {
      setConfirming(false)
    }
  }, [requireType, confirmText, targetPath, onConfirm, onClose])

  return (
    <Modal open={open} onClose={onClose} title="Confirm Delete" size="sm">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 p-3 rounded-lg bg-accent-red/10 border border-accent-red/20">
          <AlertTriangle className="w-5 h-5 text-accent-red shrink-0" />
          <div className="text-xs text-text-secondary">
            <p className="font-medium text-accent-red mb-1">This action cannot be undone.</p>
            <p>
              You are about to delete the {targetType === 'dir' ? 'folder' : 'file'}{' '}
              <span className="font-mono text-text-primary">{targetName}</span>
              {targetType === 'dir' && ' and all its contents'}.
            </p>
          </div>
        </div>

        {requireType && (
          <div>
            <label className="text-[10px] text-text-tertiary mb-1 block">Type DELETE to confirm</label>
            <input
              autoFocus
              value={confirmText}
              onChange={e => setConfirmText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleConfirm() }}
              placeholder="DELETE"
              className="w-full px-3 py-2 rounded-md bg-bg-tertiary border border-border/50 text-text-primary text-sm font-mono outline-none focus:border-accent-red/50 transition-colors"
            />
          </div>
        )}

        {error && <p className="text-accent-red text-xs">{error}</p>}

        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={confirming || (requireType && confirmText !== 'DELETE')}
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-accent-red/20 text-accent-red hover:bg-accent-red/30 transition-colors disabled:opacity-50"
          >
            {confirming ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ─── Conflict Resolution Dialog ────────────────────────────────────────

export type ConflictResolution = 'replace' | 'keep-both' | 'cancel'

interface ConflictDialogProps {
  open: boolean
  onClose: () => void
  /** Name of the file/folder that conflicts. */
  conflictName: string
  conflictType: 'file' | 'dir'
  /** The paste operation that caused the conflict. */
  operation: 'copy' | 'move'
  onResolve: (resolution: ConflictResolution) => void
}

export function ConflictDialog({ open, onClose, conflictName, conflictType, operation, onResolve }: ConflictDialogProps) {
  const [resolving, setResolving] = useState(false)

  useEffect(() => { if (open) setResolving(false) }, [open])

  const handleResolve = useCallback(async (resolution: ConflictResolution) => {
    if (resolution === 'cancel') { onClose(); return }
    setResolving(true)
    onResolve(resolution)
  }, [onResolve, onClose])

  const opLabel = operation === 'move' ? 'move' : 'copy'

  return (
    <Modal open={open} onClose={onClose} title="Name Conflict" size="sm">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 p-3 rounded-lg bg-accent-amber/10 border border-accent-amber/20">
          <AlertCircle className="w-5 h-5 text-accent-amber shrink-0" />
          <div className="text-xs text-text-secondary">
            <p className="font-medium text-accent-amber mb-1">
              A {conflictType === 'dir' ? 'folder' : 'file'} named "{conflictName}" already exists here.
            </p>
            <p>
              Choose how to handle this conflict when {operation === 'move' ? 'moving' : 'copying'} the item.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <button
            onClick={() => handleResolve('replace')}
            disabled={resolving}
            className="flex items-center gap-2 w-full px-3 py-2.5 rounded-md text-xs font-medium bg-accent-red/10 text-accent-red hover:bg-accent-red/20 transition-colors disabled:opacity-50 min-h-[40px]"
          >
            <AlertTriangle className="w-4 h-4" />
            <div className="text-left">
              <div>Replace existing</div>
              <div className="text-[10px] text-accent-red/60 font-normal">Overwrites the destination {conflictType === 'dir' ? 'folder' : 'file'}</div>
            </div>
          </button>

          <button
            onClick={() => handleResolve('keep-both')}
            disabled={resolving}
            className="flex items-center gap-2 w-full px-3 py-2.5 rounded-md text-xs font-medium bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 transition-colors disabled:opacity-50 min-h-[40px]"
          >
            <FilePlus className="w-4 h-4" />
            <div className="text-left">
              <div>Keep both</div>
              <div className="text-[10px] text-accent-cyan/60 font-normal">{`${opLabel === 'copy' ? 'Copies' : 'Moves'}`} as "{conflictName} (copy)"</div>
            </div>
          </button>

          <button
            onClick={() => handleResolve('cancel')}
            disabled={resolving}
            className="flex items-center justify-center w-full px-3 py-2 rounded-md text-xs text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors min-h-[36px]"
          >
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  )
}
