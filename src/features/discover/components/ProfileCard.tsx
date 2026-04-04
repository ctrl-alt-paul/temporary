/**
 * ProfileCard — individual scan profile card for the Discovery page grid.
 */
import { Play, Trash2, Pencil, Clock, DollarSign } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ToggleSwitch } from '@/components/ui/ToggleSwitch'
import type { ScanProfile } from '@/services/ScanService'

export const MODE_BADGES: Record<string, { label: string; variant: 'cyan' | 'purple' | 'green' }> = {
  open: { label: 'Open', variant: 'cyan' },
  competitive: { label: 'Competitive', variant: 'purple' },
  feature: { label: 'Feature', variant: 'green' },
}

export const DEPTH_BADGES: Record<string, { label: string; variant: 'default' | 'amber' }> = {
  quick: { label: 'Quick', variant: 'default' },
  deep: { label: 'Deep', variant: 'amber' },
}

const BORDER_COLORS: Record<string, string> = {
  open: 'border-l-accent-cyan',
  competitive: 'border-l-accent-purple',
  feature: 'border-l-accent-green',
}

interface ProfileCardProps {
  profile: ScanProfile
  onRun: () => void
  onEdit: () => void
  onDelete: () => void
  onToggle: () => void
  isRunning: boolean
}

export function ProfileCard({ profile, onRun, onEdit, onDelete, onToggle, isRunning }: ProfileCardProps) {
  const mode = MODE_BADGES[profile.mode] ?? { label: profile.mode, variant: 'default' as const }
  const depth = DEPTH_BADGES[profile.depth] ?? { label: profile.depth, variant: 'default' as const }

  return (
    <div className={`p-4 rounded-xl border border-border border-l-4 ${BORDER_COLORS[profile.mode] ?? 'border-l-border'} bg-bg-secondary space-y-3`}>
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-sm font-medium text-text-primary truncate">{profile.name}</span>
          <Badge variant={mode.variant}>{mode.label}</Badge>
          <Badge variant={depth.variant}>{depth.label}</Badge>
        </div>
        <ToggleSwitch enabled={!!profile.enabled} onToggle={onToggle} label="Enable profile" />
      </div>

      {/* Schedule + budget */}
      <div className="flex items-center gap-4 flex-wrap text-xs text-text-tertiary">
        {profile.schedule && (
          <span className="flex items-center gap-1.5">
            <Clock size={12} />
            {profile.schedule}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <DollarSign size={12} />
          ${(profile.budget_cap_usd ?? 0).toFixed(2)}/mo cap
        </span>
      </div>

      {/* Last run */}
      {profile.last_run_at && (
        <p className="text-xs text-text-tertiary">
          Last run: {new Date(profile.last_run_at).toLocaleString()}
          {profile.next_run_at && <> &middot; Next: {new Date(profile.next_run_at).toLocaleString()}</>}
        </p>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button variant="primary" size="sm" onClick={onRun} isLoading={isRunning} className="min-h-[44px] sm:min-h-0">
          <Play className="w-3.5 h-3.5" />
          Run Now
        </Button>
        <Button variant="secondary" size="sm" onClick={onEdit} className="min-h-[44px] sm:min-h-0">
          <Pencil className="w-3.5 h-3.5" />
          Edit
        </Button>
        <Button variant="ghost" size="sm" onClick={onDelete} className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0">
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  )
}
