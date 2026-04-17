/**
 * DexBudgetBanner — shows a warning banner on the Credits page when Dex
 * has paused work due to a budget gate. Links to Dex settings to adjust.
 * Spec: docs/dex/10n-integration-hooks.md §5
 * @module features/dex/components/DexBudgetBanner
 */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { getHeartbeat } from '@/services/DexHqService'

/** Banner shown when Dex is stopped (possibly due to budget). */
export function DexBudgetBanner() {
  const { data } = useQuery({
    queryKey: ['dex-heartbeat'],
    queryFn: getHeartbeat,
    staleTime: 10_000,
    refetchInterval: 10_000,
  })

  const isStopped = data?.status === 'stopped'
  if (!isStopped) return null

  return (
    <div className="flex items-center gap-3 px-4 py-2.5 mb-4 rounded-lg bg-accent-red/10 border border-accent-red/20">
      <AlertTriangle className="w-4 h-4 text-accent-red shrink-0" />
      <p className="text-xs text-text-primary flex-1">
        <span className="font-medium text-accent-red">Dex is stopped.</span>{' '}
        All autonomous work is paused. This may be due to a budget gate breach.
      </p>
      <Link
        to="/dex/settings"
        className="text-xs text-accent-cyan hover:text-accent-cyan/80 font-medium shrink-0"
      >
        Adjust gates →
      </Link>
    </div>
  )
}
