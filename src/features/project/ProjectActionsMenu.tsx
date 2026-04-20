/**
 * ProjectActionsMenu — shared vertical-dots kebab menu for project-level
 * actions. Used on the projects list card AND the project detail page header.
 *
 * Actions offered depend on project.status:
 *   - active / (anything not archived) → Archive + Delete
 *   - archived → Unarchive + Delete
 *
 * Archive/Unarchive are wired in here via React Query; Delete is delegated
 * to ProjectDeleteModal (toggle for folder removal + force-delete flow).
 *
 * The menu button stops click propagation so nesting inside a clickable
 * card (ProjectsPage) doesn't trigger navigation.
 */
import { useState, useRef, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { MoreVertical, Archive, ArchiveRestore, Trash2, Loader2 } from 'lucide-react'
import { archiveProject, unarchiveProject } from '@/services/ProjectService'
import { ProjectDeleteModal } from './ProjectDeleteModal'

interface ProjectActionsMenuProps {
  projectId: string
  projectName: string
  status: string
  /** Called after a successful delete. e.g. navigate('/') on the detail page. */
  onDeleted?: () => void
  /** Optional override for positioning the dropdown (e.g. for narrow cards). */
  menuClassName?: string
}

export function ProjectActionsMenu({
  projectId, projectName, status, onDeleted, menuClassName,
}: ProjectActionsMenuProps) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  // Close on outside click.
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
    queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
  }

  const archiveMut = useMutation({
    mutationFn: () => archiveProject(projectId),
    onSuccess: invalidate,
  })
  const unarchiveMut = useMutation({
    mutationFn: () => unarchiveProject(projectId),
    onSuccess: invalidate,
  })

  const pending = archiveMut.isPending || unarchiveMut.isPending
  const errorMsg = (archiveMut.error as Error | null)?.message ?? (unarchiveMut.error as Error | null)?.message

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={e => { e.stopPropagation(); setOpen(v => !v) }}
          className="p-1 rounded text-text-tertiary hover:bg-bg-tertiary transition-colors"
          title="Project actions"
          aria-label="Project actions"
        >
          {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : <MoreVertical className="w-4 h-4" />}
        </button>
        {open && (
          <div
            className={
              menuClassName ??
              'absolute right-0 top-full mt-1 z-50 min-w-[180px] bg-bg-secondary border border-border rounded-lg shadow-xl py-1'
            }
            onClick={e => e.stopPropagation()}
          >
            {status === 'archived' ? (
              <button
                type="button"
                onClick={() => { unarchiveMut.mutate(); setOpen(false) }}
                className="w-full px-3 py-2 text-left text-xs text-text-secondary hover:bg-bg-tertiary flex items-center gap-2"
              >
                <ArchiveRestore className="w-3.5 h-3.5" /> Unarchive
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { archiveMut.mutate(); setOpen(false) }}
                className="w-full px-3 py-2 text-left text-xs text-text-secondary hover:bg-bg-tertiary flex items-center gap-2"
              >
                <Archive className="w-3.5 h-3.5" /> Archive project
              </button>
            )}
            <button
              type="button"
              onClick={() => { setDeleteOpen(true); setOpen(false) }}
              className="w-full px-3 py-2 text-left text-xs text-accent-red hover:bg-bg-tertiary flex items-center gap-2"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete project
            </button>
            {errorMsg && (
              <p className="px-3 py-2 text-[11px] text-accent-red border-t border-border">{errorMsg}</p>
            )}
          </div>
        )}
      </div>

      <ProjectDeleteModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        projectId={projectId}
        projectName={projectName}
        onDeleted={onDeleted}
      />
    </>
  )
}
