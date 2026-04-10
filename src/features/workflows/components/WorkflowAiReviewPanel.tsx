/**
 * Workflow-scoped AI review panel — Pass 3.4 rework.
 *
 * Three-state UX:
 *   1. History view — lists past reviews with summary cards, plus
 *      controls to start a new review.
 *   2. Streaming view — chat-bubble style display of LLM output as
 *      it arrives, with a thinking indicator before first chunk.
 *   3. Report view — human-readable markdown report grouped by
 *      member, with accept/dismiss toggles and next-step actions.
 *
 * Reviews are persisted server-side so history survives page
 * reloads. The streaming display follows the ProjectChatPage
 * pattern (markdown rendering in a bubble).
 */
import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles, Loader2, CheckCircle2, XCircle, ChevronRight } from 'lucide-react'
import { Card, CardContent, Button, Select, Badge, EmptyState } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import {
  streamWorkflowReview,
  listWorkflowReviews,
  getWorkflowReview,
} from '@/services/OsWorkflowService'
import type {
  WorkflowAiReviewResult,
  WorkflowAiRecommendation,
  OsWorkflowDetail,
  WorkflowReviewSummary,
} from '@/services/OsWorkflowService'
import type { AiReviewMode } from '@/services/OsDefinitionService'

interface Props {
  workflow: OsWorkflowDetail
}

const MODE_OPTIONS: Array<{ value: AiReviewMode; label: string }> = [
  { value: 'default',  label: 'Default review' },
  { value: 'critique', label: 'Critique' },
  { value: 'tighten',  label: 'Tighten' },
]

const SCOPE_OPTIONS = [
  { value: 'none',   label: 'No evidence (logic only)' },
  { value: 'recent', label: 'Recent evidence' },
  { value: 'all',    label: 'All evidence' },
]

type View = 'history' | 'streaming' | 'report'

export function WorkflowAiReviewPanel({ workflow }: Props) {
  const queryClient = useQueryClient()
  const [view, setView] = useState<View>('history')
  const [model, setModel] = useState<string | null>(null)
  const [mode, setMode] = useState<AiReviewMode>('default')
  const [scope, setScope] = useState<'none' | 'recent' | 'all'>('none')

  // Streaming state
  const [streamText, setStreamText] = useState('')
  const [streamError, setStreamError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Current review result (from streaming or loaded from history)
  const [currentResult, setCurrentResult] = useState<(WorkflowAiReviewResult & { report_markdown?: string }) | null>(null)
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
  const [showRaw, setShowRaw] = useState(false)

  const streamEndRef = useRef<HTMLDivElement>(null)

  // Review history
  const historyQuery = useQuery({
    queryKey: ['os-workflow-reviews', workflow.id],
    queryFn: () => listWorkflowReviews(workflow.id),
  })

  useEffect(() => () => { abortRef.current?.abort() }, [])

  // Auto-scroll during streaming
  useEffect(() => {
    if (view === 'streaming' && streamEndRef.current?.scrollIntoView) {
      streamEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [streamText, view])

  const startReview = useCallback(() => {
    abortRef.current?.abort()
    setView('streaming')
    setStreamText('')
    setStreamError(null)
    setCurrentResult(null)
    setAccepted(new Set())
    setShowRaw(false)

    abortRef.current = streamWorkflowReview(
      workflow.id,
      { model, mode, scope },
      {
        onChunk: (text) => setStreamText((prev) => prev + text),
        onDone: (envelope) => {
          setCurrentResult(envelope)
          setAccepted(new Set(envelope.recommendations.map((r) => r.id)))
          setView('report')
          queryClient.invalidateQueries({ queryKey: ['os-workflow-reviews', workflow.id] })
        },
        onError: (message) => {
          setStreamError(message)
        },
      },
    )
  }, [workflow.id, model, mode, scope, queryClient])

  const loadReview = useCallback(async (reviewId: string) => {
    try {
      const { review } = await getWorkflowReview(reviewId)
      setCurrentResult({
        workflow_id: review.workflow_id,
        workflow_title: workflow.title,
        model: review.model,
        mode: review.mode as AiReviewMode,
        source: review.source as any,
        generated_at: review.completed_at ?? review.created_at,
        recommendations: review.recommendations,
        raw_text: review.raw_text,
        usage: review.usage,
        notice: review.error_message,
        evidence_summary: review.evidence_summary as any,
        review_id: review.id,
        report_markdown: review.report_markdown ?? undefined,
      })
      setAccepted(new Set(review.recommendations.map((r) => r.id)))
      setShowRaw(false)
      setView('report')
    } catch {
      // ignore — could show error toast
    }
  }, [workflow.title])

  const toggleAccepted = useCallback((id: string) => {
    setAccepted((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Member lookup for grouping
  const memberById = useMemo(() => {
    const byId = new Map<string, OsWorkflowDetail['members'][number]>()
    const byKey = new Map<string, OsWorkflowDetail['members'][number]>()
    for (const m of workflow.members) {
      if (m.definition_id) byId.set(m.definition_id, m)
      byKey.set(m.key, m)
    }
    return { byId, byKey }
  }, [workflow.members])

  const grouped = useMemo(() => {
    if (!currentResult) return []
    const buckets = new Map<string, { key: string; title: string; defKey: string | null; defId: string | null; recs: WorkflowAiRecommendation[] }>()
    for (const rec of currentResult.recommendations) {
      let member = rec.target_definition_id ? memberById.byId.get(rec.target_definition_id) : undefined
      if (!member && rec.target_definition_key) member = memberById.byKey.get(rec.target_definition_key)
      const key = member?.definition_id ?? rec.target_definition_id ?? 'unattributed'
      if (!buckets.has(key)) {
        buckets.set(key, {
          key,
          title: member?.title ?? rec.target_definition_key ?? 'Unattributed',
          defKey: member?.key ?? rec.target_definition_key ?? null,
          defId: member?.definition_id ?? null,
          recs: [],
        })
      }
      buckets.get(key)!.recs.push(rec)
    }
    return [...buckets.values()]
  }, [currentResult, memberById])

  const isStreaming = view === 'streaming' && !streamError && !currentResult

  return (
    <div className="space-y-4" data-testid="workflow-ai-review-panel">
      {/* ─── New review controls (always visible) ─────────────────── */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-accent-magenta" />
            <h3 className="text-sm font-semibold text-text-primary">AI Review</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ModelSelector value={model} onChange={setModel} placeholder="Gateway default" />
            <Select value={mode} options={MODE_OPTIONS} onChange={(v) => setMode(v as AiReviewMode)} placeholder="Mode" />
            <Select value={scope} options={SCOPE_OPTIONS} onChange={(v) => setScope(v as 'none' | 'recent' | 'all')} placeholder="Scope" />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" size="sm" onClick={startReview} disabled={isStreaming} data-testid="workflow-ai-review-run">
              {isStreaming ? 'Reviewing…' : 'Run review'}
            </Button>
            {view !== 'history' && (
              <Button variant="secondary" size="sm" onClick={() => { setView('history'); abortRef.current?.abort() }}>
                Back to history
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ─── History view ──────────────────────────────────────────── */}
      {view === 'history' && (
        <ReviewHistoryList
          reviews={historyQuery.data?.reviews ?? []}
          isLoading={historyQuery.isLoading}
          onSelect={loadReview}
        />
      )}

      {/* ─── Streaming view (chat-style) ───────────────────────────── */}
      {view === 'streaming' && (
        <Card>
          <CardContent className="p-4">
            <div className="space-y-3 max-h-[60vh] overflow-auto">
              {!streamText && !streamError && (
                <div className="flex items-center gap-2 bg-bg-tertiary border border-border rounded-xl px-4 py-3">
                  <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                  <span className="text-xs text-text-tertiary">Reviewing {workflow.title}…</span>
                </div>
              )}
              {streamText && (
                <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3">
                  <AssistantMarkdown text={streamText} variant="secondary" />
                </div>
              )}
              {streamError && (
                <div className="bg-accent-red/10 border border-accent-red/20 rounded-xl px-4 py-3">
                  <p className="text-sm text-accent-red">{streamError}</p>
                </div>
              )}
              <div ref={streamEndRef} />
            </div>
          </CardContent>
        </Card>
      )}

      {/* ─── Report view ───────────────────────────────────────────── */}
      {view === 'report' && currentResult && (
        <div className="space-y-4">
          {/* Report header */}
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 mb-2">
                <CheckCircle2 size={16} className="text-accent-green" />
                <h3 className="text-sm font-semibold text-text-primary">Review Complete</h3>
                {currentResult.source === 'stub' && <Badge variant="warning">stub</Badge>}
                {currentResult.source === 'llm' && currentResult.model && (
                  <Badge variant="success">{currentResult.model}</Badge>
                )}
                <span className="text-[11px] text-text-tertiary ml-auto">
                  {currentResult.recommendations.length} finding{currentResult.recommendations.length !== 1 ? 's' : ''}
                  {' · '}{accepted.size} accepted
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Markdown report */}
          {currentResult.report_markdown && (
            <Card>
              <CardContent className="p-4">
                <AssistantMarkdown text={currentResult.report_markdown} />
              </CardContent>
            </Card>
          )}

          {/* Grouped recommendations with accept toggles */}
          {grouped.length > 0 && (
            <Card>
              <CardContent className="p-4 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">Detailed Recommendations</h3>
                  <p className="text-[11px] text-text-tertiary mt-0.5">
                    Accept or dismiss each recommendation. Accepted items can be applied as changes to the affected definitions.
                  </p>
                </div>
                {grouped.map((group) => (
                  <section key={group.key}>
                    <div className="flex items-center gap-2 mb-2">
                      <h4 className="text-xs font-semibold text-text-secondary">{group.title}</h4>
                      {group.defKey && <span className="text-[10px] font-mono text-text-tertiary">{group.defKey}</span>}
                      <span className="text-[10px] text-text-tertiary">· {group.recs.length}</span>
                    </div>
                    <ul className="space-y-2">
                      {group.recs.map((rec) => (
                        <li key={rec.id} className="rounded-lg border border-border bg-bg-tertiary/20 p-3">
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              checked={accepted.has(rec.id)}
                              onChange={() => toggleAccepted(rec.id)}
                              className="mt-1 h-4 w-4 rounded border-border bg-bg-tertiary text-accent-cyan accent-accent-cyan"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <Badge variant="info">{rec.kind.replace('_', ' ')}</Badge>
                                <span className="text-sm font-semibold text-text-primary">{rec.title}</span>
                              </div>
                              {rec.description && (
                                <p className="text-xs text-text-secondary leading-relaxed">{rec.description}</p>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Raw response toggle */}
          {(streamText || currentResult.raw_text) && (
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
                  {streamText || currentResult.raw_text || '(no raw text)'}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── History list ────────────────────────────────────────────────────────

function ReviewHistoryList({
  reviews, isLoading, onSelect,
}: {
  reviews: WorkflowReviewSummary[]
  isLoading: boolean
  onSelect: (id: string) => void
}) {
  if (isLoading) {
    return (
      <Card><CardContent className="p-4">
        <div className="animate-pulse space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-lg bg-bg-tertiary" />)}
        </div>
      </CardContent></Card>
    )
  }

  if (reviews.length === 0) {
    return (
      <EmptyState
        icon={Sparkles}
        message="No reviews yet"
        description="Run your first AI review to check this workflow for logic issues, contradictions, and gaps."
      />
    )
  }

  return (
    <Card>
      <CardContent className="p-0 divide-y divide-border/60">
        {reviews.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => onSelect(r.id)}
            className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-bg-tertiary/50 transition-colors"
          >
            <div className="shrink-0">
              {r.status === 'completed' ? (
                <CheckCircle2 size={16} className="text-accent-green" />
              ) : r.status === 'failed' ? (
                <XCircle size={16} className="text-accent-red" />
              ) : (
                <Loader2 size={16} className="text-accent-cyan animate-spin" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-medium text-text-primary">{r.mode} review</span>
                <Badge variant="default" className="text-[10px]">{r.scope}</Badge>
                {r.model && <span className="text-[10px] text-text-tertiary">{r.model}</span>}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[10px] text-text-tertiary">
                  {r.recommendation_count} finding{r.recommendation_count !== 1 ? 's' : ''}
                </span>
                <span className="text-[10px] text-text-tertiary">·</span>
                <span className="text-[10px] text-text-tertiary">{formatDate(r.created_at)}</span>
              </div>
            </div>
            <ChevronRight size={14} className="text-text-tertiary shrink-0" />
          </button>
        ))}
      </CardContent>
    </Card>
  )
}

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}
