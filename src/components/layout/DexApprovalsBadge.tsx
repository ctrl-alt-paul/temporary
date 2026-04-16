/**
 * Small amber badge showing pending Dex approvals count on the sidebar nav icon.
 * Renders nothing if count is 0. Polls heartbeat at 10s for the count.
 * @module components/layout/DexApprovalsBadge
 */
import { useQuery } from '@tanstack/react-query'
import { getHeartbeat } from '@/services/DexHqService'

export function DexApprovalsBadge() {
  const { data } = useQuery({
    queryKey: ['dex-heartbeat'],
    queryFn: getHeartbeat,
    staleTime: 10_000,
    refetchInterval: 10_000,
  })

  const count = data?.pending_approvals ?? 0
  if (count === 0) return null

  return (
    <span className="absolute -top-1.5 -right-1.5 z-10 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-accent-amber text-bg-primary text-[10px] font-bold leading-none px-1 pointer-events-none shadow-[0_0_6px_rgba(255,170,0,0.4)]">
      {count > 99 ? '99+' : count}
    </span>
  )
}
