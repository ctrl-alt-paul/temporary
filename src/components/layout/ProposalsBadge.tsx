import { useQuery } from '@tanstack/react-query'
import { getStats } from '@/services/ProposalService'

/**
 * Small cyan badge showing pending proposal count.
 * Renders nothing if count is 0.
 */
export function ProposalsBadge() {
  const { data } = useQuery({
    queryKey: ['proposals', 'stats'],
    queryFn: getStats,
    staleTime: 30_000,
    refetchInterval: 30_000,
  })

  const count = data?.pending ?? 0
  if (count === 0) return null

  return (
    <span className="absolute -top-1.5 -right-1.5 z-10 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-accent-cyan text-bg-primary text-[10px] font-bold leading-none px-1 pointer-events-none shadow-[0_0_6px_rgba(0,240,255,0.4)]">
      {count > 99 ? '99+' : count}
    </span>
  )
}
