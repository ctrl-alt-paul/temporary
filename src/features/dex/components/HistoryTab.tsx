/**
 * History canvas tab — Dex's decision timeline with revert capability.
 * Shows mutations + spawns only (not reads). Grouped by day.
 * Each entry with a compensating_action gets a Revert button.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.4, docs/dex/10k-canvas-plan-history.md
 * @module features/dex/components/HistoryTab
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCcw, CheckCircle, XCircle, Loader2, ChevronDown, ChevronRight } from 'lucide-react'
import { Button, ConfirmDialog } from '@/components/ui'
import { AgentIcon } from '@/components/ui/AgentIcon'
import { cn } from '@/lib/utils'
import { getLedger, invokeTool } from '@/services/DexHqService'
import type { DexActivityItem } from '@/types/dex'

/** Ledger rows use created_at; normalize to a timestamp field. */
function getTimestamp(item: DexActivityItem): string {
  return (item as unknown as { created_at?: string }).created_at ?? item.timestamp ?? ''
}

/** Group items by date (YYYY-MM-DD). */
function groupByDate(items: DexActivityItem[]): Record<string, DexActivityItem[]> {
  const groups: Record<string, DexActivityItem[]> = {}
  for (const item of items) {
    const ts = getTimestamp(item)
    const date = ts?.slice(0, 10) ?? 'Unknown'
    ;(groups[date] ??= []).push(item)
  }
  return groups
}

/** Human label for a date group. */
function dateLabel(dateStr: string): string {
  const today = new Date().toISOString().slice(0, 10)
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
  if (dateStr === today) return 'Today'
  if (dateStr === yesterday) return 'Yesterday'
  return new Date(dateStr).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function HistoryTab() {
  const queryClient = useQueryClient()
  const [revertTarget, setRevertTarget] = useState<DexActivityItem | null>(null)
  const [reverting, setReverting] = useState(false)

  const { data, isLoading } = useQuery({
    queryKey: ['dex-history'],
    queryFn: () => getLedger({ limit: 100 }),
    refetchInterval: 15_000,
  })

  // Filter to decisions only (mutations, spawns — not reads)
  const items = (data?.rows ?? []).filter(r =>
    r.actor?.startsWith('dex') || r.actor?.startsWith('sub-agent')
  )

  const grouped = groupByDate(items)

  const handleRevert = async () => {
    if (!revertTarget) return
    setReverting(true)
    try {
      await invokeTool('revert_action', { actionId: revertTarget.id })
      queryClient.invalidateQueries({ queryKey: ['dex-history'] })
    } catch (err) {
      console.error('[HistoryTab] Revert failed:', err)
    } finally {
      setReverting(false)
      setRevertTarget(null)
    }
  }

  if (isLoading) {
    return <div className="flex items-center justify-center py-8"><Loader2 className="w-4 h-4 text-accent-cyan animate-spin" /></div>
  }

  if (items.length === 0) {
    return <p className="text-xs text-text-tertiary text-center py-8">No decision history yet</p>
  }

  return (
    <div className="space-y-4">
      {Object.entries(grouped).map(([date, dayItems]) => (
        <div key={date}>
          <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-2 border-b border-border/50 pb-1">
            {dateLabel(date)}
          </p>
          <div className="space-y-1">
            {dayItems.map(item => (
              <HistoryRow
                key={item.id}
                item={item}
                onRevert={() => setRevertTarget(item)}
              />
            ))}
          </div>
        </div>
      ))}

      {/* Revert confirmation */}
      <ConfirmDialog
        open={!!revertTarget}
        title="Revert action"
        message={`Undo "${revertTarget?.tool_name?.replace(/_/g, ' ')}"? This will execute the compensating action to restore the previous state.`}
        confirmLabel={reverting ? 'Reverting...' : 'Revert'}
        confirmVariant="danger"
        onConfirm={handleRevert}
        onCancel={() => setRevertTarget(null)}
      />
    </div>
  )
}

/** Single history entry — expandable with revert button. */
function HistoryRow({ item, onRevert }: { item: DexActivityItem; onRevert: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const agentKey = item.actor?.replace('sub-agent:', '') ?? 'dex'
  const ts = getTimestamp(item)
  const time = ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'
  const hasRevert = item.compensating_action && !item.reverted_at
  const isReverted = !!item.reverted_at

  return (
    <div className={cn(
      'rounded-md px-2.5 py-2 transition-colors hover:bg-bg-tertiary/50',
      isReverted && 'opacity-50'
    )}>
      <button type="button" onClick={() => setExpanded(!expanded)} className="w-full text-left flex items-start gap-2">
        {expanded ? <ChevronDown className="w-3 h-3 mt-1 text-text-tertiary shrink-0" /> : <ChevronRight className="w-3 h-3 mt-1 text-text-tertiary shrink-0" />}
        <AgentIcon agent={agentKey} className="w-4 h-4 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-primary">{item.tool_name?.replace(/_/g, ' ')}</span>
            {item.ok ? <CheckCircle className="w-3 h-3 text-accent-green" /> : <XCircle className="w-3 h-3 text-accent-red" />}
            {isReverted && <span className="text-[9px] text-accent-amber">reverted</span>}
          </div>
          <span className="text-[10px] text-text-tertiary">{time} · {agentKey}</span>
        </div>
      </button>

      {expanded && (
        <div className="mt-2 ml-9 space-y-2">
          {item.error && <p className="text-[10px] text-accent-red">{item.error}</p>}

          {item.input_json && (
            <details className="text-[10px] text-text-tertiary">
              <summary className="cursor-pointer hover:text-text-secondary">Input</summary>
              <pre className="mt-1 p-2 bg-bg-tertiary rounded text-[9px] overflow-x-auto max-h-24">
                {JSON.stringify(JSON.parse(item.input_json), null, 2)}
              </pre>
            </details>
          )}

          {hasRevert && (
            <Button variant="secondary" size="sm" onClick={onRevert}>
              <RotateCcw className="w-3 h-3 mr-1" />
              Revert
            </Button>
          )}

          {isReverted && item.reverted_by_action_id && (
            <p className="text-[9px] text-text-tertiary">
              Reverted by action {item.reverted_by_action_id.slice(0, 8)}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
