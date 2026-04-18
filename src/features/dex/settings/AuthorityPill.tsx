/**
 * Three-state pill selector for authority / permission toggles. Reused by
 * the Projects tab (inherit/auto/escalate), the Danger Zone global
 * authority section (auto/escalate/block), and the per-project tool
 * permissions block (inherit/allow/block).
 * @module features/dex/settings/AuthorityPill
 */
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export type PillState = 'inherit' | 'auto' | 'escalate' | 'block' | 'allow'

interface Props {
  current: PillState
  pending: PillState | null
  options: readonly PillState[]
  disabled?: boolean
  onSelect: (state: PillState) => void
}

const LABELS: Record<PillState, string> = {
  inherit: 'Inherit',
  auto: 'Auto',
  escalate: 'Escalate',
  block: 'Block',
  allow: 'Allow',
}

const ACTIVE_CLASS: Record<PillState, string> = {
  inherit: 'bg-bg-tertiary text-text-secondary border-border',
  auto: 'bg-accent-cyan/15 text-accent-cyan border-accent-cyan/40',
  allow: 'bg-accent-green/15 text-accent-green border-accent-green/40',
  escalate: 'bg-accent-amber/15 text-accent-amber border-accent-amber/40',
  block: 'bg-accent-red/15 text-accent-red border-accent-red/40',
}

export function AuthorityPill({ current, pending, options, disabled = false, onSelect }: Props) {
  return (
    <div className="shrink-0 flex gap-0.5 rounded-md bg-bg-tertiary/60 p-0.5">
      {options.map(state => {
        const isCurrent = current === state
        const isPending = pending === state
        return (
          <button
            key={state}
            type="button"
            onClick={() => onSelect(state)}
            disabled={disabled}
            className={cn(
              'text-[10px] px-2 py-1 rounded transition-colors disabled:opacity-50 min-w-[56px] text-center',
              isCurrent
                ? cn('border', ACTIVE_CLASS[state])
                : 'text-text-tertiary hover:text-text-primary border border-transparent',
            )}
          >
            {isPending ? <Loader2 className="w-3 h-3 animate-spin inline" /> : LABELS[state]}
          </button>
        )
      })}
    </div>
  )
}
