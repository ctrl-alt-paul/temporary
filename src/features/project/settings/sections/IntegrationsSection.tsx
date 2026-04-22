/**
 * Integrations pill — GitHub repo + README-task button + here.now placeholder.
 * Lifts GitHubDocsTab content. Wired in commit 7.
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §6.
 * @module features/project/settings/sections/IntegrationsSection
 */
import { Loader2 } from 'lucide-react'

interface Props {
  projectId: string
}

export function IntegrationsSection({ projectId: _projectId }: Props) {
  return (
    <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>Integrations pill — wiring arrives in P2a commit 7.</span>
    </div>
  )
}
