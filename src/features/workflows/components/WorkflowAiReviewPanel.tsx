/**
 * Workflow AI review panel — single-page flow with collapsible stages.
 *
 * All stages are visible simultaneously. Each collapses/expands
 * independently. The user can see the full pipeline at a glance.
 *
 * Stages:
 *   1. Review — run controls + streaming + summary report
 *   2. Verify Review — fact-check recommendations
 *   3. Recommendations — accept/dismiss with kind tabs
 *   4. Generate Changes — produce file edits
 *   5. Verify Changes — check edits for correctness
 *   6. Proposed Changes — diff viewer + approve/apply
 *
 * History is shown when no review is active.
 */
import { useState, useCallback, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles, Loader2, CheckCircle2, XCircle, ChevronRight, History } from 'lucide-react'
import { Card, CardContent, Button, Select, Badge, EmptyState } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { CollapsibleStage } from './CollapsibleStage'
import type { StageStatus } from './CollapsibleStage'
import { ReviewRecommendations } from './ReviewRecommendations'
import { VerifyReviewPanel } from './VerifyReviewPanel'
import { VerifyChangesPanel } from './VerifyChangesPanel'
import { ChangesDiffViewer } from './ChangesDiffViewer'
import {
  streamWorkflowReview,
  listWorkflowReviews,
  getWorkflowReview,
  generateChanges,
  approveChanges,
} from '@/services/OsWorkflowService'
import type {
  WorkflowAiReviewResult,
  OsWorkflowDetail,
  WorkflowReviewSummary,
  GenerateChangesResponse,
  VerifyReviewVerdict,
  VerifyChangesResult,
} from '@/services/OsWorkflowService'
import type { AiReviewMode } from '@/services/OsDefinitionService'

interface Props { workflow: OsWorkflowDetail }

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

export function WorkflowAiReviewPanel({ workflow }: Props) {
  const queryClient = useQueryClient()
  const [hasActiveReview, setHasActiveReview] = useState(false)

  // Controls
  const [model, setModel] = useState<string | null>(null)
  const [mode, setMode] = useState<AiReviewMode>('default')
  const [scope, setScope] = useState<'none' | 'recent' | 'all'>('none')

  // Stage 1: Review
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [streamError, setStreamError] = useState<string | null>(null)
  const [currentResult, setCurrentResult] = useState<(WorkflowAiReviewResult & { report_markdown?: string }) | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Stage 2: Verify Review
  const [verdicts, setVerdicts] = useState<Record<string, VerifyReviewVerdict>>({})

  // Stage 3: Recommendations
  const [accepted, setAccepted] = useState<Set<string>>(new Set())

  // Stage 4: Generate Changes
  const [applyModel, setApplyModel] = useState<string | null>(null)
  const [changesResult, setChangesResult] = useState<GenerateChangesResponse | null>(null)
  const [isGeneratingChanges, setIsGeneratingChanges] = useState(false)
  const [changesProgress, setChangesProgress] = useState('')
  const changesAbortRef = useRef<AbortController | null>(null)

  // Stage 5: Verify Changes
  const [changesVerification, setChangesVerification] = useState<VerifyChangesResult | null>(null)

  // Stage 6: Approve
  const [isApproving, setIsApproving] = useState(false)

  // History
  const historyQuery = useQuery({
    queryKey: ['os-workflow-reviews', workflow.id],
    queryFn: () => listWorkflowReviews(workflow.id),
  })

  useEffect(() => () => { abortRef.current?.abort(); changesAbortRef.current?.abort() }, [])

  // ─── handlers ──────────────────────────────────────────────────

  const startReview = useCallback(() => {
    abortRef.current?.abort()
    setHasActiveReview(true)
    setIsStreaming(true)
    setStreamText('')
    setStreamError(null)
    setCurrentResult(null)
    setAccepted(new Set())
    setVerdicts({})
    setChangesResult(null)
    setChangesVerification(null)

    abortRef.current = streamWorkflowReview(workflow.id, { model, mode, scope }, {
      onChunk: (text) => setStreamText((p) => p + text),
      onDone: (envelope) => {
        setCurrentResult(envelope)
        setAccepted(new Set(envelope.recommendations.map((r) => r.id)))
        setIsStreaming(false)
        queryClient.invalidateQueries({ queryKey: ['os-workflow-reviews', workflow.id] })
      },
      onError: (msg) => { setStreamError(msg); setIsStreaming(false) },
    })
  }, [workflow.id, model, mode, scope, queryClient])

  const loadReview = useCallback(async (reviewId: string) => {
    try {
      const { review } = await getWorkflowReview(reviewId)
      setCurrentResult({
        workflow_id: review.workflow_id, workflow_title: workflow.title,
        model: review.model, mode: review.mode as AiReviewMode,
        source: review.source as any, generated_at: review.completed_at ?? review.created_at,
        recommendations: review.recommendations, raw_text: review.raw_text,
        usage: review.usage, notice: review.error_message,
        evidence_summary: review.evidence_summary as any,
        review_id: review.id, report_markdown: review.report_markdown ?? undefined,
      })
      setAccepted(new Set(review.recommendations.map((r) => r.id)))
      if (review.changes) setChangesResult(review.changes)
      setHasActiveReview(true)
      setIsStreaming(false)
      setStreamText('')
    } catch { /* ignore */ }
  }, [workflow.title])

  const toggleAccepted = useCallback((id: string) => {
    setAccepted((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }, [])

  const handleVerdictsReceived = useCallback((vs: VerifyReviewVerdict[]) => {
    const map: Record<string, VerifyReviewVerdict> = {}
    for (const v of vs) map[v.recommendation_id] = v
    setVerdicts(map)
    for (const v of vs) {
      if (v.verdict === 'disputed' && accepted.has(v.recommendation_id)) {
        toggleAccepted(v.recommendation_id)
      }
    }
  }, [accepted, toggleAccepted])

  const handleGenerateChanges = useCallback(() => {
    if (!currentResult?.review_id) return
    changesAbortRef.current?.abort()
    setIsGeneratingChanges(true)
    setChangesProgress('Starting…')
    setChangesResult(null)
    setChangesVerification(null)

    changesAbortRef.current = generateChanges(currentResult.review_id, [...accepted], {
      onProgress: (evt) => setChangesProgress(
        `${evt.status === 'processing' ? 'Generating' : evt.status} ${evt.definition_title ?? evt.definition_key} (${evt.current}/${evt.total})`
      ),
      onDone: (result) => { setChangesResult(result); setIsGeneratingChanges(false); setChangesProgress('') },
      onError: (msg) => { setIsGeneratingChanges(false); setChangesProgress(`Failed: ${msg}`) },
    }, applyModel ?? model)
  }, [currentResult, accepted, applyModel, model])

  const handleApprove = useCallback(async (ids: string[]) => {
    if (!currentResult?.review_id) return
    setIsApproving(true)
    try {
      await approveChanges(currentResult.review_id, ids)
      queryClient.invalidateQueries({ queryKey: ['os-workflow-versions', workflow.id] })
    } catch (err) { console.error('Approve failed:', err) }
    finally { setIsApproving(false) }
  }, [currentResult, queryClient, workflow.id])

  // ─── derived state ─────────────────────────────────────────────

  const recs = currentResult?.recommendations ?? []
  const reviewStatus: StageStatus = isStreaming ? 'in_progress' : currentResult ? 'completed' : 'pending'
  const verdictCount = Object.keys(verdicts).length
  const verifyStatus: StageStatus = verdictCount > 0 ? 'completed' : 'pending'
  const recsStatus: StageStatus = recs.length > 0 ? 'completed' : 'pending'
  const changesStatus: StageStatus = isGeneratingChanges ? 'in_progress' : changesResult ? 'completed' : 'pending'
  const verifyChangesStatus: StageStatus = changesVerification && !changesVerification.error ? 'completed' : 'pending'
  const isVerified = verifyChangesStatus === 'completed'

  // ─── render ────────────────────────────────────────────────────

  if (!hasActiveReview) {
    return (
      <div className="space-y-4" data-testid="workflow-ai-review-panel">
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
            <Button variant="primary" size="sm" onClick={startReview} data-testid="workflow-ai-review-run">
              Run Review
            </Button>
          </CardContent>
        </Card>
        <ReviewHistory reviews={historyQuery.data?.reviews ?? []} isLoading={historyQuery.isLoading} onSelect={loadReview} />
      </div>
    )
  }

  return (
    <div className="space-y-3" data-testid="workflow-ai-review-panel">
      {/* Back to history */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setHasActiveReview(false)}
          className="inline-flex items-center gap-1.5 text-xs text-text-tertiary hover:text-accent-cyan transition-colors"
        >
          <History size={14} /> Back to review history
        </button>
        <Button variant="secondary" size="sm" onClick={startReview} disabled={isStreaming}>
          {isStreaming ? 'Reviewing…' : 'New Review'}
        </Button>
      </div>

      {/* Stage 1: Review */}
      <CollapsibleStage
        step={1} title="Review Summary" status={reviewStatus}
        summary={currentResult ? `${recs.length} findings · ${currentResult.model ?? 'default model'}` : isStreaming ? 'Running…' : undefined}
        defaultOpen={!currentResult}
      >
        {isStreaming && !streamText && (
          <div className="flex items-center gap-2 py-2">
            <Loader2 size={14} className="text-accent-cyan animate-spin" />
            <span className="text-xs text-text-tertiary">Reviewing {workflow.title}…</span>
          </div>
        )}
        {isStreaming && streamText && (
          <div className="bg-bg-tertiary border border-border rounded-lg px-3 py-2 max-h-48 overflow-auto">
            <AssistantMarkdown text={streamText} variant="secondary" />
          </div>
        )}
        {streamError && <p className="text-xs text-accent-red">{streamError}</p>}
        {currentResult?.report_markdown && (
          <AssistantMarkdown text={currentResult.report_markdown} />
        )}
      </CollapsibleStage>

      {/* Stage 2: Recommendations — see what was found first */}
      {recs.length > 0 && (
        <CollapsibleStage
          step={2} title="Recommendations" status={recsStatus}
          summary={`${accepted.size} of ${recs.length} accepted`}
          defaultOpen
        >
          <ReviewRecommendations
            recommendations={recs}
            workflow={workflow}
            accepted={accepted}
            toggleAccepted={toggleAccepted}
            verdicts={verdicts}
          />
        </CollapsibleStage>
      )}

      {/* Stage 3: Verify Review — optional fact-check of what you've seen */}
      {currentResult && recs.length > 0 && (
        <CollapsibleStage
          step={3} title="Verify Review" status={verifyStatus}
          summary={verdictCount > 0 ? `${Object.values(verdicts).filter(v => v.verdict === 'confirmed').length} confirmed · ${Object.values(verdicts).filter(v => v.verdict === 'disputed').length} disputed · ${Object.values(verdicts).filter(v => v.verdict === 'needs_refinement').length} refined` : 'Optional — fact-check recommendations against actual files'}
          defaultOpen={false}
        >
          {currentResult.review_id && (
            <VerifyReviewPanel
              reviewId={currentResult.review_id}
              recommendations={recs}
              onVerdictsReceived={handleVerdictsReceived}
            />
          )}
        </CollapsibleStage>
      )}

      {/* Stage 4: Generate Changes — turn accepted recs into edits */}
      {recs.length > 0 && (
        <CollapsibleStage
          step={4} title="Generate Changes" status={changesStatus}
          summary={
            isGeneratingChanges ? changesProgress :
            changesResult ? `${changesResult.succeeded} file${changesResult.succeeded !== 1 ? 's' : ''} edited` :
            accepted.size > 0 ? `${accepted.size} accepted — ready to generate` : 'Accept recommendations first'
          }
          defaultOpen={!changesResult}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-48">
              <ModelSelector value={applyModel} onChange={setApplyModel} placeholder="Same as review" />
            </div>
            <Button
              variant="primary" size="sm"
              onClick={handleGenerateChanges}
              disabled={isGeneratingChanges || accepted.size === 0}
            >
              {isGeneratingChanges ? 'Generating…' : `Generate Changes (${accepted.size})`}
            </Button>
          </div>
        </CollapsibleStage>
      )}

      {/* Stage 5: Proposed Changes — see the diffs */}
      {changesResult && (
        <CollapsibleStage
          step={5} title="Proposed Changes" status={changesResult ? 'completed' : 'pending'}
          summary={`${changesResult.succeeded} file${changesResult.succeeded !== 1 ? 's' : ''} with proposed edits`}
          defaultOpen
        >
          <ChangesDiffViewer
            changes={changesResult}
            onBack={() => {}}
            onApprove={handleApprove}
            isApproving={isApproving}
            isVerified={isVerified}
          />
        </CollapsibleStage>
      )}

      {/* Stage 6: Verify & Apply — check edits then approve */}
      {changesResult && (
        <CollapsibleStage
          step={6} title="Verify & Apply" status={verifyChangesStatus}
          summary={isVerified ? 'Verified — approve changes above to apply' : 'Verify proposed changes before applying'}
          defaultOpen={!isVerified}
        >
          <VerifyChangesPanel
            reviewId={currentResult!.review_id!}
            onVerificationComplete={setChangesVerification}
          />
        </CollapsibleStage>
      )}
    </div>
  )
}

// ─── History list (same as before but simplified) ────────────────────────

function ReviewHistory({ reviews, isLoading, onSelect }: {
  reviews: WorkflowReviewSummary[]; isLoading: boolean; onSelect: (id: string) => void
}) {
  if (isLoading) return <div className="animate-pulse space-y-2">{[0,1,2].map(i => <div key={i} className="h-12 rounded-xl bg-bg-tertiary" />)}</div>
  if (reviews.length === 0) return <EmptyState icon={Sparkles} message="No reviews yet" description="Run your first AI review above." />

  return (
    <Card>
      <CardContent className="p-0 divide-y divide-border/60">
        {reviews.map((r) => (
          <button key={r.id} type="button" onClick={() => onSelect(r.id)}
            className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-bg-tertiary/50 transition-colors"
          >
            <div className="shrink-0">
              {r.status === 'completed' ? <CheckCircle2 size={16} className="text-accent-green" /> :
               r.status === 'failed' ? <XCircle size={16} className="text-accent-red" /> :
               <Loader2 size={16} className="text-accent-cyan animate-spin" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-medium text-text-primary">{r.mode} review</span>
                <Badge variant="default" className="text-[10px]">{r.scope}</Badge>
                {r.model && <span className="text-[10px] text-text-tertiary">{r.model}</span>}
                {r.has_changes && <Badge variant="purple" className="text-[10px]">Has changes</Badge>}
              </div>
              <span className="text-[10px] text-text-tertiary">{r.recommendation_count} findings · {formatDate(r.created_at)}</span>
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
