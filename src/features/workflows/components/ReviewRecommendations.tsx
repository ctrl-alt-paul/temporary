/**
 * Recommendations list with kind-based sub-tabs, per-definition grouping,
 * and accept/dismiss toggles. Extracted from ReviewReportView for use
 * in the collapsible stage flow.
 *
 * Pass 4 polish.
 */
import { useState, useMemo } from 'react'
import { FileText, PlusSquare, Trash2, Pencil, MessageSquare, Wand2 } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui'
import type { WorkflowAiRecommendation, OsWorkflowDetail, VerifyReviewVerdict } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  recommendations: WorkflowAiRecommendation[]
  workflow: OsWorkflowDetail
  accepted: Set<string>
  toggleAccepted: (id: string) => void
  verdicts: Record<string, VerifyReviewVerdict>
}

type KindFilter = 'all' | 'edit_content' | 'add_section' | 'remove_section' | 'rewrite' | 'note'

const KIND_META: Record<KindFilter, { label: string; icon: typeof FileText }> = {
  all:            { label: 'All',           icon: FileText },
  edit_content:   { label: 'Edit content',  icon: Pencil },
  add_section:    { label: 'Add section',   icon: PlusSquare },
  remove_section: { label: 'Remove',        icon: Trash2 },
  rewrite:        { label: 'Rewrite',       icon: Wand2 },
  note:           { label: 'Notes',         icon: MessageSquare },
}

const KIND_BADGE: Record<string, 'cyan' | 'green' | 'red' | 'magenta' | 'amber' | 'info'> = {
  edit_content: 'cyan', add_section: 'green', remove_section: 'red', rewrite: 'magenta', note: 'amber',
}

const VERDICT_BADGE: Record<string, { label: string; variant: 'success' | 'error' | 'warning' }> = {
  confirmed: { label: 'Confirmed', variant: 'success' },
  disputed: { label: 'Disputed', variant: 'error' },
  needs_refinement: { label: 'Needs refinement', variant: 'warning' },
}

export function ReviewRecommendations({ recommendations: recs, workflow, accepted, toggleAccepted, verdicts }: Props) {
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')

  const kindCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const r of recs) c[r.kind] = (c[r.kind] ?? 0) + 1
    return c
  }, [recs])

  const visibleKinds = useMemo(() => {
    const kinds: KindFilter[] = ['all']
    for (const k of ['edit_content', 'add_section', 'remove_section', 'rewrite', 'note'] as const) {
      if (kindCounts[k]) kinds.push(k)
    }
    return kinds
  }, [kindCounts])

  const memberById = useMemo(() => {
    const byId = new Map<string, OsWorkflowDetail['members'][number]>()
    const byKey = new Map<string, OsWorkflowDetail['members'][number]>()
    for (const m of workflow.members) {
      if (m.definition_id) byId.set(m.definition_id, m)
      byKey.set(m.key, m)
    }
    return { byId, byKey }
  }, [workflow.members])

  const filtered = useMemo(() => {
    const items = kindFilter === 'all' ? recs : recs.filter((r) => r.kind === kindFilter)
    const buckets = new Map<string, { title: string; defKey: string | null; recs: WorkflowAiRecommendation[] }>()
    for (const rec of items) {
      let member = rec.target_definition_id ? memberById.byId.get(rec.target_definition_id) : undefined
      if (!member && rec.target_definition_key) member = memberById.byKey.get(rec.target_definition_key)
      const key = member?.definition_id ?? rec.target_definition_id ?? 'unattributed'
      if (!buckets.has(key)) buckets.set(key, { title: member?.title ?? rec.target_definition_key ?? 'Unattributed', defKey: member?.key ?? null, recs: [] })
      buckets.get(key)!.recs.push(rec)
    }
    return [...buckets.values()]
  }, [recs, kindFilter, memberById])

  return (
    <div className="space-y-3">
      {/* Controls row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex flex-wrap gap-1.5">
          {visibleKinds.map((k) => {
            const meta = KIND_META[k]
            const Icon = meta.icon
            const count = k === 'all' ? recs.length : kindCounts[k] ?? 0
            return (
              <button key={k} type="button" onClick={() => setKindFilter(k)}
                className={cn(
                  'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all',
                  kindFilter === k ? 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30' : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary',
                )}
              >
                <Icon size={11} /> {meta.label} <span className="tabular-nums opacity-70">{count}</span>
              </button>
            )
          })}
        </div>
        <button type="button" onClick={() => {
          const allAccepted = recs.every((r) => accepted.has(r.id))
          for (const r of recs) { if (allAccepted ? accepted.has(r.id) : !accepted.has(r.id)) toggleAccepted(r.id) }
        }} className="text-[11px] text-text-tertiary hover:text-accent-cyan transition-colors">
          {recs.every((r) => accepted.has(r.id)) ? 'Deselect all' : 'Select all'}
        </button>
      </div>

      {/* Grouped recommendations */}
      {filtered.length === 0 ? (
        <EmptyState message="No recommendations match this filter" />
      ) : (
        <div className="space-y-4">
          {filtered.map((group) => (
            <div key={group.title}>
              <div className="flex items-center gap-2 mb-2">
                <h4 className="text-xs font-semibold text-text-primary">{group.title}</h4>
                {group.defKey && <span className="text-[10px] font-mono text-text-tertiary bg-bg-tertiary px-1.5 py-0.5 rounded">{group.defKey}</span>}
                <span className="text-[10px] text-text-tertiary">{group.recs.length}</span>
              </div>
              <ul className="space-y-2">
                {group.recs.map((rec) => {
                  const isAccepted = accepted.has(rec.id)
                  const verdict = verdicts[rec.id]
                  const vBadge = verdict ? VERDICT_BADGE[verdict.verdict] : null
                  return (
                    <li key={rec.id} className={cn(
                      'rounded-xl border p-3 transition-all',
                      verdict?.verdict === 'disputed' && 'border-accent-red/30 bg-accent-red/5 opacity-70',
                      verdict?.verdict !== 'disputed' && isAccepted && 'border-accent-cyan/30 bg-accent-cyan/5',
                      !verdict && !isAccepted && 'border-border bg-bg-secondary',
                    )}>
                      <div className="flex items-start gap-3">
                        <input type="checkbox" checked={isAccepted} onChange={() => toggleAccepted(rec.id)}
                          className="mt-0.5 h-4 w-4 rounded border-border bg-bg-tertiary text-accent-cyan accent-accent-cyan cursor-pointer" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <Badge variant={KIND_BADGE[rec.kind] ?? 'info'} className="text-[10px] capitalize">{rec.kind.replace('_', ' ')}</Badge>
                            {vBadge && <Badge variant={vBadge.variant} className="text-[10px]">{vBadge.label}</Badge>}
                            <span className="text-sm font-semibold text-text-primary leading-snug">{rec.title}</span>
                          </div>
                          {rec.description && <p className="text-xs text-text-secondary leading-relaxed">{rec.description}</p>}
                          {verdict?.refinement && (
                            <div className="mt-2 rounded-lg bg-accent-amber/10 border border-accent-amber/20 p-2">
                              <p className="text-[11px] text-text-secondary"><span className="font-medium text-accent-amber">Refinement:</span> {verdict.refinement}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
