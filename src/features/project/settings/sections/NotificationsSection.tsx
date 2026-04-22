/**
 * Notifications pill — per-project mode selector backed by A2 writes to
 * notification_preferences (scope='project'). Wired in commit 7.
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §4.
 * @module features/project/settings/sections/NotificationsSection
 */
import { Loader2 } from 'lucide-react'

interface Props {
  projectId: string
}

export function NotificationsSection({ projectId: _projectId }: Props) {
  return (
    <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>Notifications pill — wiring arrives in P2a commit 7.</span>
    </div>
  )
}
