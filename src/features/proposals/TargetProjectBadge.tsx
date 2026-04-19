/**
 * Target-project badge — shows the project name as a small pill and deep-links
 * to the project detail page. Renders nothing when target_project_id is null.
 *
 * Slice 05.6 §5b (§10 §6.5).
 * @module features/proposals/TargetProjectBadge
 */
import { useNavigate } from 'react-router-dom'
import { FolderOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useProjectLookup } from './hooks/useProjectLookup'

interface Props {
  targetProjectId: string | null
  /** When true, clicking navigates to the project. When false, it's a read-only pill. */
  linkable?: boolean
  className?: string
}

export function TargetProjectBadge({ targetProjectId, linkable = true, className }: Props) {
  const navigate = useNavigate()
  const lookup = useProjectLookup()
  if (!targetProjectId) return null

  const name = lookup.getName(targetProjectId)
  const isDeleted = name === 'Project (deleted)'

  const baseClasses = cn(
    'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium',
    'border',
    isDeleted
      ? 'border-border/50 text-text-tertiary bg-bg-tertiary/50'
      : 'border-accent-cyan/30 text-accent-cyan bg-accent-cyan/[0.08]',
    linkable && !isDeleted && 'hover:bg-accent-cyan/[0.15] cursor-pointer transition-colors',
    className,
  )

  const content = (
    <>
      <FolderOpen size={11} />
      <span className="truncate max-w-[160px]">{name ?? '…'}</span>
    </>
  )

  if (!linkable || isDeleted) {
    return <span className={baseClasses}>{content}</span>
  }
  return (
    <button
      type="button"
      className={baseClasses}
      onClick={(e) => {
        e.stopPropagation()
        navigate(`/projects/${targetProjectId}`)
      }}
      title={`Open ${name}`}
    >
      {content}
    </button>
  )
}
