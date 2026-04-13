/**
 * ConflictWarning — banner shown when a scheduled time overlaps existing jobs.
 * Offers auto-stagger to move the new job after the last conflict.
 */
import { AlertTriangle } from 'lucide-react'

interface ConflictJob {
  id: string
  title: string
  scheduled_at: string | null
  created_at: string
  estimated_duration_min: number
}

interface ConflictWarningProps {
  conflicts: ConflictJob[]
  onAutoStagger: () => void
}

export function ConflictWarning({ conflicts, onAutoStagger }: ConflictWarningProps) {
  return (
    <div className="rounded-lg border border-accent-yellow/30 bg-accent-yellow/5 p-3 space-y-2">
      <div className="flex items-center gap-2 text-xs text-accent-yellow font-medium">
        <AlertTriangle className="w-3.5 h-3.5" />
        {conflicts.length} job{conflicts.length !== 1 ? 's' : ''} already scheduled
      </div>
      <div className="space-y-1">
        {conflicts.slice(0, 3).map(c => (
          <p key={c.id} className="text-[10px] text-text-secondary pl-5">
            {c.title} ({new Date(c.scheduled_at ?? c.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, ~{c.estimated_duration_min}m)
          </p>
        ))}
      </div>
      <div className="flex gap-2 pl-5">
        <button type="button" onClick={onAutoStagger}
          className="text-[10px] font-medium text-accent-cyan hover:underline">
          Auto-stagger &rarr;
        </button>
      </div>
    </div>
  )
}
