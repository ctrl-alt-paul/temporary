/**
 * Agent icon — visual identity for Dex and the six sub-agents per spec 01.
 * Names locked: Dex, Rift, Nova, Knox, Stitch, Stride, Echo.
 *
 * Used on calendar job blocks, activity feed rows, Dex HQ messages, etc. so the
 * CEO can identify "who did this work" at a glance. Generic fallback used when
 * agent_key is null/unknown (Phase A — most jobs have no attribution yet; Phase B
 * populates real values via the Dex toolbelt ledger).
 *
 * @module components/ui/AgentIcon
 */
import { Brain, Compass, Palette, Wrench, Bug, Rocket, Satellite, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Locked sub-agent identity keys (spec 01 §3). */
export type AgentKey = 'dex' | 'rift' | 'nova' | 'knox' | 'stitch' | 'stride' | 'echo'

/** Map from agent key to display metadata. Lives next to the component so renames are atomic. */
const AGENT_META: Record<AgentKey, { label: string; icon: LucideIcon; tone: string }> = {
  dex:    { label: 'Dex',    icon: Brain,     tone: 'text-accent-cyan' },
  rift:   { label: 'Rift',   icon: Compass,   tone: 'text-accent-magenta' },
  nova:   { label: 'Nova',   icon: Palette,   tone: 'text-accent-purple' },
  knox:   { label: 'Knox',   icon: Wrench,    tone: 'text-accent-amber' },
  stitch: { label: 'Stitch', icon: Bug,       tone: 'text-accent-green' },
  stride: { label: 'Stride', icon: Rocket,    tone: 'text-accent-blue' },
  echo:   { label: 'Echo',   icon: Satellite, tone: 'text-accent-yellow' },
}

interface AgentIconProps {
  agent?: AgentKey | string | null
  /** Pixel size; default 14 (matches calendar block density). */
  size?: number
  /** Override tone class; defaults to per-agent neon colour. */
  className?: string
  /** Add a tooltip with the agent's full name. */
  withTitle?: boolean
}

/**
 * Render the icon for an agent. Returns null when no attribution is available
 * (Phase A — most jobs have no agent yet) so the layout doesn't show a generic
 * placeholder dot for every block. Phase B will populate real agent_key values
 * and the icons will appear automatically.
 */
export function AgentIcon({ agent, size = 14, className, withTitle = true }: AgentIconProps): JSX.Element | null {
  const key = (agent ?? '').toLowerCase() as AgentKey
  const meta = AGENT_META[key]
  if (!meta) return null
  const Icon = meta.icon
  return <Icon size={size} className={cn(meta.tone, className)} aria-label={meta.label} {...(withTitle ? { 'data-title': meta.label } : {})} />
}

/** Get the human label for an agent key (e.g. for tooltips, activity feed). */
export function agentLabel(agent?: AgentKey | string | null): string {
  const key = (agent ?? '').toLowerCase() as AgentKey
  return AGENT_META[key]?.label ?? 'Unattributed'
}
