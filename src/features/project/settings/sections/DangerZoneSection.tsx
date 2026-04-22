/**
 * Danger zone pill — per-project tool allowlist overrides for tools
 * classified danger_zone. Lifts ToolPermissionsSection from ProjectCard.
 * Wired in commit 7.
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §7.
 * @module features/project/settings/sections/DangerZoneSection
 */
import { Loader2 } from 'lucide-react'

interface Props {
  projectId: string
}

export function DangerZoneSection({ projectId: _projectId }: Props) {
  return (
    <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>Danger zone pill — wiring arrives in P2a commit 7.</span>
    </div>
  )
}
