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
import { useState, useCallback, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles, Loader2, CheckCircle2, XCircle, ChevronRight } from 'lucide-react'
import { Card, CardContent, Button, Select, Badge, EmptyState } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { ReviewReportView } from './ReviewReportView'
import { ChangesDiffViewer } from './ChangesDiffViewer'
import {
  streamWorkflowReview,
  listWorkflowReviews,
  getWorkflowReview,
  generateChanges,
  approveChanges,
  requestSecondOpinion,
} from '@/services/OsWorkflowService'
import type {
  WorkflowAiReviewResult,
  OsWorkflowDetail,
  WorkflowReviewSummary,
  GenerateChangesResponse,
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

type View = 'history' | 'streaming' | 'report' | 'changes'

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

  // Changes state (Path A stage 2)
  const [applyModel, setApplyModel] = useState<string | null>(null)
  const [changesResult, setChangesResult] = useState<GenerateChangesResponse | null>(null)
  const [isGeneratingChanges, setIsGeneratingChanges] = useState(false)
  const [isRequestingSecondOpinion, setIsRequestingSecondOpinion] = useState(false)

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
      // Restore changes if they were previously generated
      if (review.changes) {
        setChangesResult(review.changes)
        setView('changes')
      } else {
        setChangesResult(null)
        setView('report')
      }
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

  const [changesProgress, setChangesProgress] = useState<string>('')
  const changesAbortRef = useRef<AbortController | null>(null)

  const handleGenerateChanges = useCallback(() => {
    if (!currentResult?.review_id) return
    changesAbortRef.current?.abort()
    setIsGeneratingChanges(true)
    setChangesProgress('Starting…')
    setChangesResult(null)

    changesAbortRef.current = generateChanges(
      currentResult.review_id,
      [...accepted],
      {
        onProgress: (evt) => {
          setChangesProgress(`${evt.status === 'processing' ? 'Generating' : evt.status} ${evt.definition_title ?? evt.definition_key} (${evt.current}/${evt.total})`)
        },
        onDone: (result) => {
          setChangesResult(result)
          setView('changes')
          setIsGeneratingChanges(false)
          setChangesProgress('')
        },
        onError: (message) => {
          console.error('Generate changes failed:', message)
          setIsGeneratingChanges(false)
          setChangesProgress(`Failed: ${message}`)
        },
      },
      applyModel ?? model,
    )
  }, [currentResult, accepted, applyModel, model])

  const handleSecondOpinion = useCallback(async () => {
    if (!currentResult?.review_id) return
    setIsRequestingSecondOpinion(true)
    try {
      const result = await requestSecondOpinion(currentResult.review_id, model)
      setCurrentResult(result)
      setAccepted(new Set(result.recommendations.map((r) => r.id)))
      queryClient.invalidateQueries({ queryKey: ['os-workflow-reviews', workflow.id] })
    } catch (err) {
      console.error('Second opinion failed:', err)
    } finally {
      setIsRequestingSecondOpinion(false)
    }
  }, [currentResult, model, queryClient, workflow.id])

  const [isApproving, setIsApproving] = useState(false)

  const handleApproveChanges = useCallback(async (approvedIds: string[]) => {
    if (!currentResult?.review_id) return
    setIsApproving(true)
    try {
      await approveChanges(currentResult.review_id, approvedIds)
      queryClient.invalidateQueries({ queryKey: ['os-workflow-versions', workflow.id] })
      // Stay on changes view — the user can see which were applied
    } catch (err) {
      console.error('Approve changes failed:', err)
    } finally {
      setIsApproving(false)
    }
  }, [currentResult, queryClient, workflow.id])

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
        <ReviewReportView
          result={currentResult}
          workflow={workflow}
          accepted={accepted}
          toggleAccepted={toggleAccepted}
          streamText={streamText}
          onGenerateChanges={currentResult.review_id ? handleGenerateChanges : undefined}
          isGeneratingChanges={isGeneratingChanges}
          changesProgress={changesProgress}
          onSecondOpinion={currentResult.review_id ? handleSecondOpinion : undefined}
          isRequestingSecondOpinion={isRequestingSecondOpinion}
          applyModel={applyModel}
          onApplyModelChange={setApplyModel}
        />
      )}

      {/* ─── Changes diff view ─────────────────────────────────────── */}
      {view === 'changes' && changesResult && (
        <ChangesDiffViewer
          changes={changesResult}
          onBack={() => setView('report')}
          onApprove={handleApproveChanges}
          isApproving={isApproving}
        />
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
