/**
 * Engine pins pill — project default engine/model + per-stage overrides +
 * chat/review engine+model. Deliberately excluded from preset bundles.
 * Wired in commit 5.
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §2.
 * @module features/project/settings/sections/EnginePinsSection
 */
import { Loader2 } from 'lucide-react'

interface Props {
  projectId: string
}

export function EnginePinsSection({ projectId: _projectId }: Props) {
  return (
    <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>Engine pins pill — wiring arrives in P2a commit 5.</span>
    </div>
  )
}
