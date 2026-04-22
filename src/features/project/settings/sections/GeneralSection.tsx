/**
 * General pill — identity + autonomy + execution + scheduling + authority.
 * Wired in commit 4 (panel shell lands in commit 3 as a stub).
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §1.
 * @module features/project/settings/sections/GeneralSection
 */
import { Loader2 } from 'lucide-react'

interface Props {
  projectId: string
}

export function GeneralSection({ projectId: _projectId }: Props) {
  return (
    <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>General pill — wiring arrives in P2a commit 4.</span>
    </div>
  )
}
