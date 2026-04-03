/**
 * ScoreBar — Horizontal bar with percentage fill for displaying scores.
 * Used in project analytics to visualize quality scores and review ratings.
 * @module
 */
import { cn } from '@/lib/utils'

export interface ScoreBarProps {
  score: number
  max?: number
}

export function ScoreBar({ score, max = 5 }: ScoreBarProps) {
  const pct = Math.min(100, (score / max) * 100)
  const color = score >= 4 ? 'bg-accent-green' : score >= 3 ? 'bg-accent-yellow' : 'bg-accent-red'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
        <div className={cn('h-full rounded-full transition-all', color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-mono text-text-secondary w-8 text-right">{score.toFixed(1)}</span>
    </div>
  )
}
