/**
 * Approvals canvas tab — actionable queue of items needing CEO decision.
 * Shows rich context: what Dex wants to do, why it needs approval, the input
 * parameters, project context. Compact action buttons (not oversized).
 * Spec: docs/dex/02-dex-hq-ui-spec.md §4, docs/dex/10j-canvas-approvals.md
 * @module features/dex/components/ApprovalsTab
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ShieldAlert, Wallet, Clock, Loader2, Check, X, ChevronDown } from 'lucide-react'
import { EmptyState } from '@/components/ui'
import { cn } from '@/lib/utils'
import { listApprovals, approveApproval, rejectApproval, deferApproval } from '@/services/DexHqService'

/** Shape from the actual API — audit_log rows tagged as approvals, enriched by backend. */
interface ApprovalRow {
  id: string
  message: string | null
  tool_name: string | null
  actor: string | null
  project_id: string | null
  severity: string
  created_at: string
  pinned: number
  input: Record<string, unknown> | null
  output: { status?: string; reason?: string; expires_at?: string } | null
  metadata: { reason?: string; expires_at?: string } | null
  input_json: string | null
  enriched?: {
    title: string
    description: string
    project_name: string | null
    entity_name: string | null
    entity_link: string | null
  }
}

/** Icon + colour for the approval reason. */
function reasonVisual(reason: string | undefined) {
  if (reason === 'danger_zone') return { icon: ShieldAlert, color: 'text-accent-red', bg: 'bg-accent-red/8', label: 'Danger Zone' }
  if (reason === 'budget') return { icon: Wallet, color: 'text-accent-amber', bg: 'bg-accent-amber/8', label: 'Budget gate' }
  if (reason?.includes('tier')) return { icon: AlertTriangle, color: 'text-accent-amber', bg: 'bg-accent-amber/8', label: 'Tier downgrade' }
  return { icon: Clock, color: 'text-accent-cyan', bg: 'bg-accent-cyan/8', label: 'Approval required' }
}

/** Format tool_name for display — e.g. convert_proposal_to_project → "Convert proposal to project" */
function formatTool(name: string | null): string {
  if (!name) return 'Unknown action'
  return name.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
}

/** Summarise the input parameters for quick scanning. */
function summariseInput(input: Record<string, unknown> | null): string {
  if (!input) return ''
  const entries = Object.entries(input).filter(([, v]) => v != null && v !== '')
  if (entries.length === 0) return ''
  return entries.map(([k, v]) => {
    const val = typeof v === 'string' ? (v.length > 40 ? v.slice(0, 40) + '…' : v) : String(v)
    return `${k.replace(/_/g, ' ')}: ${val}`
  }).join(' · ')
}

/** Time-ago formatter. */
function timeAgo(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  if (min < 1440) return `${Math.floor(min / 60)}h ago`
  return `${Math.floor(min / 1440)}d ago`
}

function staleHours(createdAt: string): number {
  return (Date.now() - new Date(createdAt).getTime()) / 3_600_000
}

export function ApprovalsTab() {
  const queryClient = useQueryClient()
  const [actionInFlight, setActionInFlight] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['dex-approvals'],
    queryFn: () => listApprovals('pending'),
    refetchInterval: 5_000,
  })
  const approvals = (data?.approvals ?? []) as unknown as ApprovalRow[]

  const handleAction = async (id: string, action: 'approve' | 'reject' | 'defer', hours?: number) => {
    setActionInFlight(id)
    try {
      if (action === 'approve') await approveApproval(id)
      else if (action === 'reject') await rejectApproval(id)
      else if (action === 'defer' && hours) await deferApproval(id, hours)
      queryClient.invalidateQueries({ queryKey: ['dex-approvals'] })
      queryClient.invalidateQueries({ queryKey: ['dex-heartbeat'] })
    } catch (err) {
      console.error(`[ApprovalsTab] ${action} failed:`, err)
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

  return (
    <div className="space-y-2">
      <p className="text-[10px] text-text-tertiary mb-1">{approvals.length} pending approval{approvals.length !== 1 ? 's' : ''}</p>

      {approvals.map(approval => {
        const reason = approval.metadata?.reason || approval.output?.reason
        const visual = reasonVisual(reason)
        const Icon = visual.icon
        const hours = staleHours(approval.created_at)
        const isStale = hours > 1
        const isVeryStale = hours > 24
        const busy = actionInFlight === approval.id
        const isExpanded = expandedId === approval.id
        const inputSummary = summariseInput(approval.input)

        return (
          <div
            key={approval.id}
            className={cn(
              'rounded-lg border transition-colors',
              isVeryStale ? 'border-accent-red/40' :
              isStale ? 'border-accent-amber/30' :
              'border-border'
            )}
          >
            {/* Main row — always visible */}
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : approval.id)}
              className="w-full text-left px-3 py-2.5 flex items-start gap-2.5"
            >
              <div className={cn('p-1.5 rounded-md shrink-0 mt-0.5', visual.bg)}>
                <Icon className={cn('w-3.5 h-3.5', visual.color)} />
              </div>
              <div className="flex-1 min-w-0">
                {/* Title — enriched human-readable or fallback */}
                <p className="text-xs font-medium text-text-primary leading-snug">
                  {approval.enriched?.title || approval.message || `Dex wants to ${formatTool(approval.tool_name).toLowerCase()}`}
                </p>

                {/* Description — explains why / what happens */}
                {approval.enriched?.description && (
                  <p className="text-[10px] text-text-secondary mt-0.5 leading-relaxed">
                    {approval.enriched.description}
                  </p>
                )}

                {/* Context line: project name + reason + time + stale badge */}
                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                  {approval.enriched?.project_name && (
                    <span className="text-[10px] font-medium text-text-secondary bg-bg-tertiary px-1.5 py-0.5 rounded">
                      {approval.enriched.project_name}
                    </span>
                  )}
                  <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded', visual.bg, visual.color)}>
                    {visual.label}
                  </span>
                  <span className="text-[10px] text-text-tertiary">{timeAgo(approval.created_at)}</span>
                  {isStale && (
                    <span className={cn(
                      'text-[9px] px-1.5 py-0.5 rounded-full font-medium',
                      isVeryStale ? 'bg-accent-red/10 text-accent-red' : 'bg-accent-amber/10 text-accent-amber'
                    )}>
                      {isVeryStale ? 'stale 24h+' : 'stale'}
                    </span>
                  )}
                </div>

                {/* Input parameter summary (only if no enriched description) */}
                {!approval.enriched?.description && inputSummary && (
                  <p className="text-[10px] text-text-tertiary mt-1 truncate">{inputSummary}</p>
                )}
              </div>
              <ChevronDown className={cn('w-3.5 h-3.5 text-text-tertiary shrink-0 mt-1 transition-transform', isExpanded && 'rotate-180')} />
            </button>

            {/* Expanded detail + actions */}
            {isExpanded && (
              <div className="px-3 pb-3 space-y-2.5 border-t border-border/50 pt-2.5">
                {/* Full input parameters */}
                {approval.input && Object.keys(approval.input).length > 0 && (
                  <div>
                    <p className="text-[10px] font-medium text-text-tertiary mb-1">Parameters</p>
                    <div className="bg-bg-tertiary rounded-md p-2 text-[10px] font-mono text-text-secondary space-y-0.5">
                      {Object.entries(approval.input).map(([k, v]) => (
                        <div key={k} className="flex gap-2">
                          <span className="text-text-tertiary shrink-0">{k}:</span>
                          <span className="truncate">{typeof v === 'string' ? v : JSON.stringify(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actor + project + entity link */}
                <div className="flex items-center gap-3 text-[10px] text-text-tertiary flex-wrap">
                  {approval.actor && <span>Requested by <span className="text-text-secondary font-medium">{approval.actor}</span></span>}
                  {approval.enriched?.project_name && <span>in <span className="text-text-secondary font-medium">{approval.enriched.project_name}</span></span>}
                  {approval.enriched?.entity_link && (
                    <a href={approval.enriched.entity_link} className="text-accent-cyan hover:text-accent-cyan/80 underline">
                      View {approval.enriched.entity_name || 'entity'} →
                    </a>
                  )}
                </div>

                {/* Compact action buttons */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAction(approval.id, 'approve')}
                    disabled={busy}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20 transition-colors disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAction(approval.id, 'reject')}
                    disabled={busy}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-accent-red/10 text-accent-red hover:bg-accent-red/20 transition-colors disabled:opacity-50"
                  >
                    <X className="w-3 h-3" />
                    Reject
                  </button>
                  <select
                    onChange={e => { if (e.target.value) handleAction(approval.id, 'defer', Number(e.target.value)); e.target.value = '' }}
                    className="text-[10px] bg-bg-tertiary border border-border rounded px-2 py-1 text-text-tertiary cursor-pointer"
                    disabled={busy}
                    defaultValue=""
                  >
                    <option value="" disabled>Defer…</option>
                    <option value="1">1 hour</option>
                    <option value="4">4 hours</option>
                    <option value="24">24 hours</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
