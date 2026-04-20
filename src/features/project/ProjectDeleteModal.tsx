/**
 * ProjectDeleteModal — shared destructive-delete confirmation, used by the
 * projects list card menu and the project detail page header menu.
 *
 * Flow:
 *   1. User opens the modal. Toggle: "Also delete project folder from disk"
 *      (default ON — matches the original one-shot behaviour).
 *   2. User clicks "Delete Forever". Mutation fires.
 *   3. If the backend returns `runningTasks > 0`, we reveal a second-step
 *      "Force delete anyway" confirm panel. A second click re-posts with
 *      `force=true`.
 *   4. On success, invalidates project queries and calls onDeleted.
 */
import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Trash2, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { deleteProject, type DeleteProjectResult } from '@/services/ProjectService'

interface ProjectDeleteModalProps {
  open: boolean
  onClose: () => void
  projectId: string
  projectName: string
  /** Called after a successful delete (e.g. navigate home). */
  onDeleted?: () => void
}

export function ProjectDeleteModal({ open, onClose, projectId, projectName, onDeleted }: ProjectDeleteModalProps) {
  const queryClient = useQueryClient()
  const [removeFolder, setRemoveFolder] = useState(true)
  const [blocked, setBlocked] = useState<{ reason: string; runningTasks: number } | null>(null)
  const [clientError, setClientError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setRemoveFolder(true)
      setBlocked(null)
      setClientError(null)
    }
  }, [open])

  const mutation = useMutation({
    mutationFn: (force: boolean) =>
      deleteProject(projectId, { keepFolder: !removeFolder, force }),
    onSuccess: (result: DeleteProjectResult) => {
      if (!result.ok) {
        if (result.runningTasks && result.runningTasks > 0) {
          setBlocked({ reason: result.reason ?? 'Tasks still running', runningTasks: result.runningTasks })
          return
        }
        setClientError(result.reason ?? 'Delete failed')
        return
      }
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      onDeleted?.()
      onClose()
    },
    onError: (err: Error) => {
      setClientError(err.message)
    },
  })

  return (
    <Modal open={open} onClose={onClose} title={`Delete ${projectName}`}>
      <div className="space-y-4">
        {!blocked ? (
          <>
            <div className="rounded-lg bg-accent-red/5 border border-accent-red/20 p-3">
              <p className="text-sm text-text-primary font-medium">⚠️ This cannot be undone</p>
              <ul className="mt-2 text-xs text-text-secondary space-y-1 list-disc list-inside">
                <li>All tasks, deliverables, sessions, and history will be deleted</li>
                <li>Any systemd services will be removed</li>
                <li>The linked idea will return to Exploring status</li>
              </ul>
            </div>

            <label className="flex items-start gap-3 p-3 rounded-lg border border-border bg-bg-tertiary/50 cursor-pointer hover:border-accent-red/30 transition-colors">
              <input
                type="checkbox"
                checked={removeFolder}
                onChange={e => setRemoveFolder(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-accent-red shrink-0"
              />
              <div className="flex-1">
                <p className="text-sm text-text-primary font-medium">Also delete the project folder from disk</p>
                <p className="text-[11px] text-text-tertiary mt-0.5">
                  {removeFolder
                    ? 'The on-disk project directory will be removed (rm -rf). Uncheck to keep the folder — DB rows go, files stay.'
                    : 'The folder will be kept on disk. Only DB rows will be deleted — you can re-import the folder later.'}
                </p>
              </div>
            </label>

            {clientError && <p className="text-xs text-accent-red">{clientError}</p>}

            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => mutation.mutate(false)}
                disabled={mutation.isPending}
              >
                {mutation.isPending
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  : <Trash2 className="w-3.5 h-3.5 mr-1.5" />}
                Delete Forever
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-lg bg-accent-red/10 border border-accent-red/40 p-3 flex gap-3">
              <AlertTriangle className="w-5 h-5 text-accent-red shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm text-text-primary font-medium">{blocked.reason}</p>
                <p className="text-xs text-text-secondary mt-1">
                  Forcing delete while {blocked.runningTasks} task{blocked.runningTasks === 1 ? '' : 's'} are
                  {blocked.runningTasks === 1 ? ' is' : ' are'} running may leave orphaned CLI processes or partial
                  writes. Confirm only if you are sure nothing important is in flight.
                </p>
              </div>
            </div>

            {clientError && <p className="text-xs text-accent-red">{clientError}</p>}

            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => mutation.mutate(true)}
                disabled={mutation.isPending}
              >
                {mutation.isPending
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  : <Trash2 className="w-3.5 h-3.5 mr-1.5" />}
                Force Delete Anyway
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
