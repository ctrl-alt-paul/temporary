/**
 * QA pill — per-stage bug routing + per-project qa_block_mode + auto_run_qa_fixes
 * authority grant. Wired in commit 6.
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §3.
 * @module features/project/settings/sections/QaSection
 */
import { Loader2 } from 'lucide-react'

interface Props {
  projectId: string
}

export function QaSection({ projectId: _projectId }: Props) {
  return (
    <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>QA pill — wiring arrives in P2a commit 6.</span>
    </div>
  )
}
