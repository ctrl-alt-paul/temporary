/**
 * CostsFooter — project cost summary with expandable department breakdown.
 * @module components/project/CostsFooter
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DollarSign, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getProjectCosts } from '@/services/OrchestratorService'

/**
 * Displays total project cost, deliverable count, and token usage.
 * Expands to show per-department cost breakdown.
 */
export function CostsFooter({ projectId }: { projectId: string }) {
  const [expanded, setExpanded] = useState(false)
  const costsQuery = useQuery({
    queryKey: ['project-costs', projectId],
    queryFn: () => getProjectCosts(projectId),
    refetchInterval: 30000,
  })
  const costs = costsQuery.data
  if (!costs || costs.deliverable_count === 0) return null

  return (
    <div className="mt-6">
      <button onClick={() => setExpanded(!expanded)}
        className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-2.5 rounded-lg bg-bg-tertiary/60 border border-border hover:bg-bg-tertiary transition-colors">
        <div className="flex flex-wrap items-center gap-2">
          <DollarSign className="w-3.5 h-3.5 text-accent-cyan" />
          <span className="text-xs font-medium text-text-primary">${costs.total_cost.toFixed(4)} total</span>
          <span className="text-[10px] text-text-tertiary">· {costs.deliverable_count} deliverable{costs.deliverable_count !== 1 ? 's' : ''}</span>
          <span className="text-[10px] text-text-tertiary">· {costs.totalTokens.toLocaleString()} tokens</span>
        </div>
        <ChevronDown className={cn('w-3 h-3 text-text-tertiary transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <div className="mt-2 rounded-lg border border-border bg-bg-secondary divide-y divide-border/50">
          {costs.byDepartment.map((dept: any, i: number) => (
            <div key={i} className="px-4 py-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-medium text-text-primary">{dept.department || 'Unassigned'}</p>
                <p className="text-[10px] text-text-tertiary">{dept.deliverable_count} deliverable{dept.deliverable_count !== 1 ? 's' : ''}</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-mono text-text-primary">${dept.cost_usd.toFixed(4)}</p>
                <p className="text-[10px] text-text-tertiary">{(dept.tokens_input + dept.tokens_output).toLocaleString()} tok</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
