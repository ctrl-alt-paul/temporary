/**
 * Fill indicator dots for canvas sections.
 * Displays ●●● (rich), ●●○ (partial), ●○○ (thin), or ○○○ (empty) based on item count.
 */

import { cn } from '@/lib/utils'

interface FillIndicatorProps {
  count: number
}

export function FillIndicator({ count }: FillIndicatorProps) {
  const level = count === 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 2 : 3
  return (
    <span className="flex gap-0.5 ml-2">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            'w-1.5 h-1.5 rounded-full transition-colors',
            i < level ? 'bg-accent-cyan' : 'bg-bg-active'
          )}
        />
      ))}
    </span>
  )
}
