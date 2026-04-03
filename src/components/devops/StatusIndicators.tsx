/**
 * DevOps status indicator components — StageBadge, StateIndicator, StateBadge.
 * @module components/devops/StatusIndicators
 */
import { Badge } from '@/components/ui'
import type { DevOpsProject } from '@/types/devops'

const STAGE_MAP: Record<string, { emoji: string; label: string }> = {
  idea:     { emoji: '💡', label: 'Idea' },
  brief:    { emoji: '📋', label: 'Brief' },
  spec:     { emoji: '📐', label: 'Spec' },
  design:   { emoji: '🎨', label: 'Design' },
  build:    { emoji: '🔨', label: 'Build' },
  test:     { emoji: '🧪', label: 'Test' },
  launch:   { emoji: '🚀', label: 'Launch' },
  maintain: { emoji: '🔧', label: 'Maintain' },
  grow:     { emoji: '📈', label: 'Grow' },
}

/** Renders a badge with the stage emoji and label. */
export function StageBadge({ stage }: { stage: string }) {
  const info = STAGE_MAP[stage]
  if (!info) return <Badge variant="default">{stage}</Badge>
  return (
    <Badge variant="default">
      <span className="mr-1">{info.emoji}</span>
      {info.label}
    </Badge>
  )
}

/** Renders a coloured dot indicator with state label. */
export function StateIndicator({ state }: { state: DevOpsProject['state'] }) {
  const map: Record<DevOpsProject['state'], { colour: string; label: string; pulse: boolean }> = {
    running:         { colour: 'bg-accent-green',  label: 'Running',       pulse: true },
    stopped:         { colour: 'bg-text-tertiary',  label: 'Stopped',       pulse: false },
    failed:          { colour: 'bg-accent-red',     label: 'Failed',        pulse: false },
    'not-installed': { colour: 'bg-accent-yellow',  label: 'Not installed', pulse: false },
    none:            { colour: 'bg-text-tertiary',  label: 'No service',    pulse: false },
    unknown:         { colour: 'bg-accent-yellow',  label: 'Unknown',       pulse: false },
  }
  const { colour, label, pulse } = map[state] ?? map.unknown
  return (
    <span className="flex items-center gap-2">
      <span className={`inline-block w-2.5 h-2.5 rounded-full ${colour} ${pulse ? 'animate-pulse' : ''}`} />
      <span className="text-sm font-medium text-text-primary">{label}</span>
    </span>
  )
}

/** Renders a simplified badge variant of the state indicator. */
export function StateBadge({ state }: { state: DevOpsProject['state'] }) {
  const map: Record<DevOpsProject['state'], 'success' | 'error' | 'warning' | 'default'> = {
    running: 'success', stopped: 'default', failed: 'error',
    'not-installed': 'warning', none: 'default', unknown: 'warning',
  }
  return <Badge variant={map[state] ?? 'default'}>{state === 'not-installed' ? 'Not installed' : state === 'none' ? 'No service' : state.charAt(0).toUpperCase() + state.slice(1)}</Badge>
}
