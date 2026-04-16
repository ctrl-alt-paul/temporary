/**
 * Approvals canvas tab — actionable queue of items needing CEO decision.
 * 11 approval types with inline approve/reject/defer actions.
 * Stale badges, severity sorting, Telegram reminder tracking.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §4, docs/dex/10j-canvas-approvals.md
 * @module features/dex/components/ApprovalsTab
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle, XCircle, Clock, AlertTriangle, Loader2 } from 'lucide-react'
import { Button, EmptyState } from '@/components/ui'
import { ProjectPill } from '@/components/ui/ProjectPill'
import { cn } from '@/lib/utils'
import { listApprovals, approveApproval, rejectApproval, deferApproval } from '@/services/DexHqService'
import type { DexApproval } from '@/types/dex'

const SEVERITY_ICON: Record<string, typeof AlertTriangle> = {
  critical: AlertTriangle,
  error: XCircle,
  warn: Clock,
  info: CheckCircle,
}

const SEVERITY_COLOR: Record<string, string> = {
  critical: 'text-accent-red',
  error: 'text-accent-red',
  warn: 'text-accent-amber',
  info: 'text-accent-cyan',
}

/** Human-readable type label from target_tool + reason. */
function typeLabel(approval: DexApproval): string {
  if (approval.reason?.includes('tier_downgrade')) return 'Tier downgrade blocked'
  if (approval.reason?.includes('budget')) return 'Budget threshold'
  if (approval.reason?.includes('danger_zone')) return 'Danger Zone action'
  const tool = approval.target_tool?.replace(/_/g, ' ') ?? 'Action'
  return tool.charAt(0).toUpperCase() + tool.slice(1)
}

/** Time-ago formatter. */
function timeAgo(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 60) return `${min}m ago`
  if (min < 1440) return `${Math.floor(min / 60)}h ago`
  return `${Math.floor(min / 1440)}d ago`
}

/** Stale status (>1h amber, >24h red). */
function staleStatus(createdAt: string): 'fresh' | 'stale' | 'very_stale' {
  const hours = (Date.now() - new Date(createdAt).getTime()) / 3_600_000
  if (hours > 24) return 'very_stale'
  if (hours > 1) return 'stale'
  return 'fresh'
}

export function ApprovalsTab() {
  const queryClient = useQueryClient()
  const [actionInFlight, setActionInFlight] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['dex-approvals'],
    queryFn: () => listApprovals('pending'),
    refetchInterval: 5_000,
  })
  const approvals = data?.approvals ?? []

  const handleApprove = async (id: string) => {
    setActionInFlight(id)
    try {
      await approveApproval(id)
      queryClient.invalidateQueries({ queryKey: ['dex-approvals'] })
    } catch (err) {
      console.error('[ApprovalsTab] Approve failed:', err)
    } finally {
      setActionInFlight(null)
    }
  }

  const handleReject = async (id: string) => {
    setActionInFlight(id)
    try {
      await rejectApproval(id)
      queryClient.invalidateQueries({ queryKey: ['dex-approvals'] })
    } catch (err) {
      console.error('[ApprovalsTab] Reject failed:', err)
    } finally {
      setActionInFlight(null)
    }
  }

  const handleDefer = async (id: string, hours: number) => {
    setActionInFlight(id)
    try {
      await deferApproval(id, hours)
      queryClient.invalidateQueries({ queryKey: ['dex-approvals'] })
    } catch (err) {
      console.error('[ApprovalsTab] Defer failed:', err)
    } finally {
      setActionInFlight(null)
    }
  }

  if (isLoading) {
    return <div className="flex items-center justify-center py-8"><Loader2 className="w-4 h-4 text-accent-cyan animate-spin" /></div>
  }

  if (approvals.length === 0) {
    return <EmptyState message="All clear" description="No pending approvals. Dex is operating within permissions." />
  }

  // Sort: severity desc, then age asc. Deferred to bottom.
  const sorted = [...approvals].sort((a, b) => {
    const sevOrder: Record<string, number> = { critical: 0, error: 1, warn: 2, info: 3 }
    const sa = sevOrder[a.severity] ?? 4
    const sb = sevOrder[b.severity] ?? 4
    if (a.deferred_count > 0 && b.deferred_count === 0) return 1
    if (a.deferred_count === 0 && b.deferred_count > 0) return -1
    if (sa !== sb) return sa - sb
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  })

  return (
    <div className="space-y-2">
      {sorted.map(approval => {
        const Icon = SEVERITY_ICON[approval.severity] ?? Clock
        const color = SEVERITY_COLOR[approval.severity] ?? 'text-text-tertiary'
        const stale = staleStatus(approval.created_at)
        const busy = actionInFlight === approval.id

        return (
          <div key={approval.id} className={cn(
            'rounded-lg border p-3 space-y-2 transition-colors',
            stale === 'very_stale' ? 'border-accent-red/30 bg-accent-red/5' :
            stale === 'stale' ? 'border-accent-amber/30 bg-accent-amber/5' :
            'border-border bg-bg-tertiary/50'
          )}>
            {/* Header */}
            <div className="flex items-start gap-2">
              <Icon className={cn('w-4 h-4 mt-0.5 shrink-0', color)} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-text-primary">{typeLabel(approval)}</span>
                  <span className="text-[10px] text-text-tertiary">{timeAgo(approval.created_at)}</span>
                  {stale !== 'fresh' && (
                    <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium',
                      stale === 'very_stale' ? 'bg-accent-red/10 text-accent-red' : 'bg-accent-amber/10 text-accent-amber'
                    )}>stale</span>
                  )}
                  {approval.deferred_count > 0 && (
                    <span className="text-[9px] text-text-tertiary">deferred {approval.deferred_count}x</span>
                  )}
                </div>
                {approval.reason && (
                  <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">{approval.reason}</p>
                )}
              </div>
            </div>

            {/* Context chips */}
            <div className="flex items-center gap-2 ml-6">
              {approval.project_id && <ProjectPill projectId={approval.project_id} />}
              {approval.actor && <span className="text-[10px] text-text-tertiary">{approval.actor}</span>}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 ml-6">
              <Button variant="primary" size="sm" onClick={() => handleApprove(approval.id)} disabled={busy}>
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Approve'}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => handleReject(approval.id)} disabled={busy}>
                Reject
              </Button>
              <select
                onChange={e => { if (e.target.value) handleDefer(approval.id, Number(e.target.value)); e.target.value = '' }}
                className="text-[10px] bg-bg-tertiary border border-border rounded px-1.5 py-0.5 text-text-tertiary cursor-pointer min-h-[24px]"
                disabled={busy}
                defaultValue=""
              >
                <option value="" disabled>Defer...</option>
                <option value="1">1 hour</option>
                <option value="4">4 hours</option>
                <option value="24">24 hours</option>
              </select>
            </div>
          </div>
        )
      })}
    </div>
  )
}
