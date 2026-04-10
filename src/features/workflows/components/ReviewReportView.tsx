/**
 * Review report view — shown after an AI review completes.
 *
 * Layout:
 *   1. Status bar (model, finding count, accepted count)
 *   2. Executive summary (markdown)
 *   3. Recommendations with kind-based sub-tabs
 *   4. Action bar (Generate Changes for accepted items)
 *   5. Raw response toggle
 *
 * Pass 3 polish — CEO-grade visual standard.
 */
import { useState, useMemo } from 'react'
import { CheckCircle2, Wand2, FileText, PlusSquare, Trash2, Pencil, MessageSquare, Scale } from 'lucide-react'
import { Card, CardContent, Badge, EmptyState, Button } from '@/components/ui'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { ModelSelector } from '@/components/ui/ModelSelector'
import type { WorkflowAiReviewResult, WorkflowAiRecommendation, OsWorkflowDetail } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  result: WorkflowAiReviewResult & { report_markdown?: string }
  workflow: OsWorkflowDetail
  accepted: Set<string>
  toggleAccepted: (id: string) => void
  streamText: string
  onGenerateChanges?: () => void
  isGeneratingChanges?: boolean
  changesProgress?: string
  onSecondOpinion?: () => void
  isRequestingSecondOpinion?: boolean
  applyModel: string | null
  onApplyModelChange: (model: string | null) => void
}

type KindFilter = 'all' | 'edit_content' | 'add_section' | 'remove_section' | 'rewrite' | 'note'

const KIND_META: Record<KindFilter, { label: string; icon: typeof FileText; accent: string }> = {
  all:            { label: 'All',           icon: FileText,      accent: 'text-text-secondary' },
  edit_content:   { label: 'Edit content',  icon: Pencil,        accent: 'text-accent-cyan' },
  add_section:    { label: 'Add section',   icon: PlusSquare,    accent: 'text-accent-green' },
  remove_section: { label: 'Remove',        icon: Trash2,        accent: 'text-accent-red' },
  rewrite:        { label: 'Rewrite',       icon: Wand2,         accent: 'text-accent-magenta' },
  note:           { label: 'Notes',         icon: MessageSquare, accent: 'text-accent-amber' },
}

const KIND_BADGE_VARIANT: Record<string, 'cyan' | 'green' | 'red' | 'magenta' | 'amber' | 'info'> = {
  edit_content: 'cyan',
  add_section: 'green',
  remove_section: 'red',
  rewrite: 'magenta',
  note: 'amber',
}

export function ReviewReportView({
  result, workflow, accepted, toggleAccepted, streamText,
  onGenerateChanges, isGeneratingChanges, changesProgress,
  onSecondOpinion, isRequestingSecondOpinion,
  applyModel, onApplyModelChange,
}: Props) {
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [showRaw, setShowRaw] = useState(false)

  const recs = result.recommendations ?? []

  // Count per kind for the tab badges
  const kindCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const r of recs) counts[r.kind] = (counts[r.kind] ?? 0) + 1
    return counts
  }, [recs])

  // Visible kinds (only show tabs that have recommendations)
  const visibleKinds = useMemo(() => {
    const kinds: KindFilter[] = ['all']
    for (const k of ['edit_content', 'add_section', 'remove_section', 'rewrite', 'note'] as const) {
      if (kindCounts[k]) kinds.push(k)
    }
    return kinds
  }, [kindCounts])

  // Member lookup
  const memberById = useMemo(() => {
    const byId = new Map<string, OsWorkflowDetail['members'][number]>()
    const byKey = new Map<string, OsWorkflowDetail['members'][number]>()
    for (const m of workflow.members) {
      if (m.definition_id) byId.set(m.definition_id, m)
      byKey.set(m.key, m)
    }
    return { byId, byKey }
  }, [workflow.members])

  // Filter + group
  const filtered = useMemo(() => {
    const items = kindFilter === 'all' ? recs : recs.filter((r) => r.kind === kindFilter)
    // Group by target definition
    const buckets = new Map<string, { title: string; defKey: string | null; recs: WorkflowAiRecommendation[] }>()
    for (const rec of items) {
      let member = rec.target_definition_id ? memberById.byId.get(rec.target_definition_id) : undefined
      if (!member && rec.target_definition_key) member = memberById.byKey.get(rec.target_definition_key)
      const key = member?.definition_id ?? rec.target_definition_id ?? 'unattributed'
      if (!buckets.has(key)) {
        buckets.set(key, {
          title: member?.title ?? rec.target_definition_key ?? 'Unattributed',
          defKey: member?.key ?? rec.target_definition_key ?? null,
          recs: [],
        })
      }
      buckets.get(key)!.recs.push(rec)
    }
    return [...buckets.values()]
  }, [recs, kindFilter, memberById])

  const acceptedCount = [...accepted].filter((id) => recs.some((r) => r.id === id)).length

  return (
    <div className="space-y-4">
      {/* ─── Status bar ──────────────────────────────────────────── */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-2 flex-wrap">
            <CheckCircle2 size={16} className="text-accent-green shrink-0" />
            <h3 className="text-sm font-semibold text-text-primary">Review Complete</h3>
            {result.source === 'stub' && <Badge variant="warning">stub</Badge>}
            {result.source === 'llm' && result.model && (
              <Badge variant="success">{result.model}</Badge>
            )}
            <div className="flex items-center gap-3 ml-auto">
              <span className="text-[11px] text-text-tertiary">
                <span className="text-text-secondary font-medium tabular-nums">{recs.length}</span> finding{recs.length !== 1 ? 's' : ''}
                {' · '}<span className="text-accent-cyan font-medium tabular-nums">{acceptedCount}</span> accepted
              </span>
              {onSecondOpinion && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onSecondOpinion}
                  disabled={isRequestingSecondOpinion}
                >
                  <Scale size={14} className="mr-1" />
                  {isRequestingSecondOpinion ? 'Requesting…' : 'Second Opinion'}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ─── Executive summary ───────────────────────────────────── */}
      {result.report_markdown && (
        <Card>
          <CardContent className="p-4 sm:p-5">
            <AssistantMarkdown text={result.report_markdown} />
          </CardContent>
        </Card>
      )}

      {/* ─── Recommendations with kind tabs ──────────────────────── */}
      {recs.length > 0 && (
        <Card>
          <CardContent className="p-0">
            {/* Header + kind sub-tabs */}
            <div className="px-4 pt-4 pb-3 border-b border-border/60">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">Detailed Recommendations</h3>
                  <p className="text-[11px] text-text-tertiary mt-0.5">
                    Accept the recommendations you agree with, then generate the actual file changes.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = new Set(recs.map((r) => r.id))
                      const allAccepted = recs.every((r) => accepted.has(r.id))
                      if (allAccepted) {
                        for (const id of allIds) toggleAccepted(id)
                      } else {
                        for (const r of recs) if (!accepted.has(r.id)) toggleAccepted(r.id)
                      }
                    }}
                    className="text-[11px] text-text-tertiary hover:text-accent-cyan transition-colors"
                  >
                    {recs.every((r) => accepted.has(r.id)) ? 'Deselect all' : 'Select all'}
                  </button>
                </div>
              </div>

              {/* Kind filter pills */}
              <div className="flex flex-wrap gap-1.5">
                {visibleKinds.map((k) => {
                  const meta = KIND_META[k]
                  const Icon = meta.icon
                  const count = k === 'all' ? recs.length : kindCounts[k] ?? 0
                  const isActive = kindFilter === k
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKindFilter(k)}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all',
                        isActive
                          ? 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30'
                          : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary',
                      )}
                    >
                      <Icon size={12} />
                      {meta.label}
                      <span className="tabular-nums opacity-70">{count}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Grouped recommendations */}
            <div className="divide-y divide-border/40">
              {filtered.length === 0 ? (
                <div className="p-6">
                  <EmptyState message="No recommendations match this filter" />
                </div>
              ) : (
                filtered.map((group) => (
                  <div key={group.title} className="p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <h4 className="text-xs font-semibold text-text-primary">{group.title}</h4>
                      {group.defKey && (
                        <span className="text-[10px] font-mono text-text-tertiary bg-bg-tertiary px-1.5 py-0.5 rounded">
                          {group.defKey}
                        </span>
                      )}
                      <span className="text-[10px] text-text-tertiary">
                        {group.recs.length} item{group.recs.length !== 1 ? 's' : ''}
                      </span>
                    </div>
                    <ul className="space-y-2">
                      {group.recs.map((rec) => (
                        <RecommendationCard
                          key={rec.id}
                          rec={rec}
                          isAccepted={accepted.has(rec.id)}
                          onToggle={() => toggleAccepted(rec.id)}
                        />
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>

            {/* Action bar */}
            {acceptedCount > 0 && (
              <div className="px-4 py-3 border-t border-border bg-bg-tertiary/30 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs text-text-tertiary">
                    {isGeneratingChanges && changesProgress ? (
                      <span className="text-accent-cyan">{changesProgress}</span>
                    ) : (
                      <><span className="text-text-secondary font-medium tabular-nums">{acceptedCount}</span> recommendation{acceptedCount !== 1 ? 's' : ''} accepted</>
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="w-48">
                      <ModelSelector value={applyModel} onChange={onApplyModelChange} placeholder="Same model" />
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={onGenerateChanges}
                      disabled={isGeneratingChanges || !onGenerateChanges}
                      data-testid="review-generate-changes"
                    >
                      <Wand2 size={14} className="mr-1.5" />
                      {isGeneratingChanges ? 'Generating changes…' : 'Generate Changes'}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ─── Raw response toggle ─────────────────────────────────── */}
      {(streamText || result.raw_text) && (
        <div>
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="text-[11px] text-text-tertiary hover:text-accent-cyan transition-colors"
          >
            {showRaw ? 'Hide raw response' : 'Show raw response'}
          </button>
          {showRaw && (
            <pre className="mt-2 text-[11px] font-mono text-text-secondary whitespace-pre-wrap max-h-[50vh] overflow-auto rounded-md bg-bg-tertiary/30 p-3">
              {streamText || result.raw_text || '(no raw text)'}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Recommendation card ─────────────────────────────────────────────────

function RecommendationCard({
  rec, isAccepted, onToggle,
}: {
  rec: WorkflowAiRecommendation
  isAccepted: boolean
  onToggle: () => void
}) {
  const variant = KIND_BADGE_VARIANT[rec.kind] ?? 'info'
  return (
    <li
      className={cn(
        'rounded-xl border p-3 sm:p-4 transition-all',
        isAccepted
          ? 'border-accent-cyan/30 bg-accent-cyan/5'
          : 'border-border bg-bg-secondary hover:border-border/80',
      )}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={isAccepted}
          onChange={onToggle}
          className="mt-0.5 h-4 w-4 rounded border-border bg-bg-tertiary text-accent-cyan accent-accent-cyan cursor-pointer"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1.5 flex-wrap">
            <Badge variant={variant} className="text-[10px] capitalize">
              {rec.kind.replace('_', ' ')}
            </Badge>
            <span className="text-sm font-semibold text-text-primary leading-snug">{rec.title}</span>
          </div>
          {rec.description && (
            <p className="text-xs text-text-secondary leading-relaxed">{rec.description}</p>
          )}
        </div>
      </div>
    </li>
  )
}
