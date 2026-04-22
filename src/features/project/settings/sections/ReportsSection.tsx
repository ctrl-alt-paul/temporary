/**
 * Reports pill — per-project reports_mode selector. Column stored today;
 * Phase 3 (#012) wires gateService.js:138 to consult it.
 * Wired in commit 7.
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §5.
 * @module features/project/settings/sections/ReportsSection
 */
import { Loader2 } from 'lucide-react'

interface Props {
  projectId: string
}

export function ReportsSection({ projectId: _projectId }: Props) {
  return (
    <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>Reports pill — wiring arrives in P2a commit 7.</span>
    </div>
  )
}
