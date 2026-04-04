/**
 * ScanHistoryTable — table of past scan runs for the Discovery page.
 */
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { Clock } from 'lucide-react'
import type { ScanRun } from '@/services/ScanService'
import { MODE_BADGES, DEPTH_BADGES } from './ProfileCard'

const STATUS_COLORS: Record<string, string> = {
  running: 'bg-accent-cyan animate-pulse',
  completed: 'bg-accent-green',
  failed: 'bg-accent-red',
  cancelled: 'bg-text-tertiary',
  queued: 'bg-accent-amber',
}

interface ScanHistoryTableProps {
  scans: ScanRun[]
}

export function ScanHistoryTable({ scans }: ScanHistoryTableProps) {
  if (scans.length === 0) {
    return <EmptyState icon={Clock} message="No scan history" description="Run a scan to see results here." />
  }

  return (
    <>
      {/* Mobile: card layout */}
      <div className="space-y-3 sm:hidden">
        {scans.map((s) => (
          <div key={s.id} className="rounded-lg border border-border/50 bg-bg-tertiary/30 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-text-secondary">
                {s.created_at ? new Date(s.created_at).toLocaleDateString() : '\u2014'}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                <span className={`w-2 h-2 rounded-full ${STATUS_COLORS[s.status] ?? 'bg-text-tertiary'}`} />
                {s.status}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={MODE_BADGES[s.mode]?.variant ?? 'default'}>
                {MODE_BADGES[s.mode]?.label ?? s.mode}
              </Badge>
              <Badge variant={DEPTH_BADGES[s.depth]?.variant ?? 'default'}>
                {DEPTH_BADGES[s.depth]?.label ?? s.depth}
              </Badge>
            </div>
            <div className="flex items-center justify-between text-xs text-text-tertiary">
              <span>{s.proposals_found ?? s.proposals_created ?? 0} proposals</span>
              <span>${(s.cost_usd ?? 0).toFixed(3)}</span>
              <span className="truncate max-w-[100px]">{(s as unknown as Record<string, string>).model_used || 'default'}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop: table layout */}
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-border text-text-tertiary text-xs">
              <th className="text-left py-2 pr-3 font-medium">Date</th>
              <th className="text-left py-2 pr-3 font-medium">Mode</th>
              <th className="text-left py-2 pr-3 font-medium">Depth</th>
              <th className="text-right py-2 pr-3 font-medium">Proposals</th>
              <th className="text-right py-2 pr-3 font-medium">Cost</th>
              <th className="text-left py-2 pr-3 font-medium">Model</th>
              <th className="text-left py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {scans.map((s) => (
              <tr key={s.id} className="border-b border-border/50 hover:bg-bg-tertiary/30 transition-colors">
                <td className="py-2 pr-3 text-text-secondary text-xs">
                  {s.created_at ? new Date(s.created_at).toLocaleDateString() : '\u2014'}
                </td>
                <td className="py-2 pr-3">
                  <Badge variant={MODE_BADGES[s.mode]?.variant ?? 'default'}>
                    {MODE_BADGES[s.mode]?.label ?? s.mode}
                  </Badge>
                </td>
                <td className="py-2 pr-3">
                  <Badge variant={DEPTH_BADGES[s.depth]?.variant ?? 'default'}>
                    {DEPTH_BADGES[s.depth]?.label ?? s.depth}
                  </Badge>
                </td>
                <td className="py-2 pr-3 text-right text-text-primary">
                  {s.proposals_found ?? s.proposals_created ?? 0}
                </td>
                <td className="py-2 pr-3 text-right text-text-tertiary">
                  ${(s.cost_usd ?? 0).toFixed(3)}
                </td>
                <td className="py-2 pr-3 text-xs text-text-tertiary truncate max-w-[120px]">
                  {(s as unknown as Record<string, string>).model_used || 'default'}
                </td>
                <td className="py-2">
                  <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                    <span className={`w-2 h-2 rounded-full ${STATUS_COLORS[s.status] ?? 'bg-text-tertiary'}`} />
                    {s.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
