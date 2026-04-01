import { cn } from '@/lib/utils'

interface UsagePillProps {
  label: string
  utilization: number
  resetsAt?: string | null
}

function formatCountdown(resetsAt: string): string {
  const diff = new Date(resetsAt).getTime() - Date.now()
  if (diff <= 0) return 'Resetting'
  const h = Math.floor(diff / 3_600_000)
  const m = Math.floor((diff % 3_600_000) / 60_000)
  if (h > 24) return `${Math.floor(h / 24)}d ${h % 24}h`
  return `${h}h ${m}m`
}

export function UsagePill({ label, utilization, resetsAt }: UsagePillProps) {
  const pct = Math.min(100, Math.max(0, utilization))
  const colorClass = pct > 80 ? 'bg-accent-red' : pct > 60 ? 'bg-accent-yellow' : 'bg-accent-green'
  const glowClass = pct > 80 ? 'shadow-glow-red' : ''
  const textColor = pct > 80 ? 'text-accent-red' : 'text-text-tertiary'

  const tooltip = resetsAt
    ? `${label}: ${Math.round(utilization)}% \u2014 resets in ${formatCountdown(resetsAt)}`
    : `${label}: ${Math.round(utilization)}%`

  return (
    <div className="flex items-center gap-1.5 flex-shrink-0" title={tooltip}>
      <span className="text-xs text-text-tertiary">{label}</span>
      <div className="w-14 h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
        <div
          className={cn('h-full rounded-full transition-all duration-500', colorClass, glowClass)}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={cn('text-xs tabular-nums', textColor)}>
        {Math.round(utilization)}%
      </span>
    </div>
  )
}
