/**
 * Workflow AI review panel — stepper-based flow.
 *
 * A horizontal stepper at the top shows the pipeline. Clicking a step
 * shows its content below. Each step unlocks sequentially, with
 * optional steps (Verify) skippable.
 *
 * Steps: Review → Verify → Changes → Proposed → Verify & Apply
 */
import { useState, useCallback, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles, Loader2, CheckCircle2, XCircle, ChevronRight, History } from 'lucide-react'
import { Card, CardContent, Button, Select, Badge, EmptyState } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { ReviewStepper } from './ReviewStepper'
import type { StepDef } from './ReviewStepper'
import { StepReview } from './StepReview'
import { StepGenerateChanges } from './StepGenerateChanges'
import { StepVerifyAndApply } from './StepVerifyAndApply'
import { ChangesDiffViewer } from './ChangesDiffViewer'
import {
  streamWorkflowReview, listWorkflowReviews, getWorkflowReview,
  generateChanges, approveChanges,
} from '@/services/OsWorkflowService'
import type {
  WorkflowAiReviewResult, OsWorkflowDetail, WorkflowReviewSummary,
  GenerateChangesResponse, VerifyReviewVerdict, VerifyChangesResult,
} from '@/services/OsWorkflowService'
import type { AiReviewMode } from '@/services/OsDefinitionService'

interface Props { workflow: OsWorkflowDetail }

const STEPS: StepDef[] = [
  { key: 'review',  label: 'Review' },
  { key: 'changes', label: 'Changes' },
  { key: 'apply',   label: 'Verify & Apply' },
]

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
  const [currentStep, setCurrentStep] = useState('review')
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set())

  // Controls
  const [model, setModel] = useState<string | null>(null)
  const [mode, setMode] = useState<AiReviewMode>('default')
  const [scope, setScope] = useState<'none' | 'recent' | 'all'>('none')

  // Step 1: Review
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [streamError, setStreamError] = useState<string | null>(null)
  const [currentResult, setCurrentResult] = useState<(WorkflowAiReviewResult & { report_markdown?: string; session_key?: string }) | null>(null)
  const [reviewStartedAt, setReviewStartedAt] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Step 2: Verify Review
  const [verdicts, setVerdicts] = useState<Record<string, VerifyReviewVerdict>>({})

  // Step 1+2: Accepted recommendations
  const [accepted, setAccepted] = useState<Set<string>>(new Set())

  // Step 3: Generate Changes
  const [applyModel, setApplyModel] = useState<string | null>(null)
  const [changesResult, setChangesResult] = useState<GenerateChangesResponse | null>(null)
  const [isGeneratingChanges, setIsGeneratingChanges] = useState(false)
  const [changesProgress, setChangesProgress] = useState('')
  const [generateStartedAt, setGenerateStartedAt] = useState<string | null>(null)

  // Step 5: Verify Changes
  const [changesVerification, setChangesVerification] = useState<VerifyChangesResult | null>(null)
  const isVerified = !!changesVerification && !changesVerification.error

  // Step 3: Apply
  const [isApproving, setIsApproving] = useState(false)
  const [hasFeedback, setHasFeedback] = useState(false)
  const [iteration, setIteration] = useState(0)

  // History
  const historyQuery = useQuery({
    queryKey: ['os-workflow-reviews', workflow.id],
    queryFn: () => listWorkflowReviews(workflow.id),
  })

  const markComplete = useCallback((step: string) => {
    setCompletedSteps((prev) => new Set([...prev, step]))
  }, [])

  // Poll active review — any browser/device sees the latest state.
  // Polls every 5s when status is 'running' or 'generating', stops when settled.
  const activeReviewId = currentResult?.review_id
  const reviewPollQuery = useQuery({
    queryKey: ['os-workflow-review-poll', activeReviewId],
    queryFn: () => getWorkflowReview(activeReviewId!),
    enabled: !!activeReviewId && hasActiveReview,
    refetchInterval: 5000,
  })

  // Sync polled data into local state when server-side state advances.
  // This is the core mechanism: any browser/device sees the latest state.
  const serverProgress = reviewPollQuery.data?.review?.progress_text ?? null
  const serverSessionKey = reviewPollQuery.data?.review?.session_key ?? currentResult?.session_key ?? null

  useEffect(() => {
    const review = reviewPollQuery.data?.review
    if (!review || !activeReviewId) return

    // Sync progress text for display
    if (review.progress_text) {
      setChangesProgress(review.progress_text)
    }

    // If server shows changes but we don't have them locally, load them
    if (review.changes && !changesResult) {
      setChangesResult(review.changes)
      setIsGeneratingChanges(false)
      setChangesProgress('')
      markComplete('changes')
      markComplete('diffs')
      if (currentStep === 'changes') setCurrentStep('diffs')
    }
    // If server shows verdicts but we don't have them locally, load them
    if (review.verdicts?.length && Object.keys(verdicts).length === 0) {
      const map: Record<string, VerifyReviewVerdict> = {}
      for (const v of review.verdicts) map[v.recommendation_id] = v
      setVerdicts(map)
      markComplete('verify')
    }
    // If server shows verify_changes but we don't have them locally, load them
    if (review.verify_changes && !changesVerification) {
      setChangesVerification(review.verify_changes)
      markComplete('apply')
    }
    // If generation finished (no more progress), clear generating state
    if (review.status === 'completed' && !review.progress_text && isGeneratingChanges) {
      setIsGeneratingChanges(false)
      setChangesProgress('')
    }
  }, [reviewPollQuery.data, activeReviewId, changesResult, verdicts, changesVerification, currentStep, markComplete, isGeneratingChanges])

  useEffect(() => () => { abortRef.current?.abort() }, [])

  // ─── handlers ──────────────────────────────────────────────────

  const startReview = useCallback(() => {
    abortRef.current?.abort()
    setHasActiveReview(true)
    setCurrentStep('review')
    setCompletedSteps(new Set())
    setIsStreaming(true)
    setReviewStartedAt(new Date().toISOString())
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
        markComplete('review')
        queryClient.invalidateQueries({ queryKey: ['os-workflow-reviews', workflow.id] })
      },
      onError: (msg) => { setStreamError(msg); setIsStreaming(false) },
    })
  }, [workflow.id, model, mode, scope, queryClient, markComplete])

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

      // Restore persisted state for 3-step model
      const done = new Set<string>(['review'])
      if (review.verdicts?.length) {
        const map: Record<string, VerifyReviewVerdict> = {}
        for (const v of review.verdicts) map[v.recommendation_id] = v
        setVerdicts(map)
      }
      if (review.changes) {
        setChangesResult(review.changes)
        setIteration(review.changes.iteration ?? 0)
        done.add('changes')
      }
      if (review.verify_changes) {
        setChangesVerification(review.verify_changes)
        if (review.verify_changes.all_pass) done.add('apply')
        else setHasFeedback(true)
      }
      setCompletedSteps(done)
      if (review.status === 'generating') {
        setCurrentStep('changes')
        setIsGeneratingChanges(true)
      } else {
        setCurrentStep(review.changes ? 'changes' : 'review')
      }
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

  const handleGenerateChanges = useCallback(async () => {
    if (!currentResult?.review_id) return
    setIsGeneratingChanges(true)
    setGenerateStartedAt(new Date().toISOString())
    setChangesResult(null)
    setChangesVerification(null)
    try {
      await generateChanges(currentResult.review_id, [...accepted], applyModel ?? model)
      // Job started — polling will pick up results and progress_text
    } catch (err) {
      setIsGeneratingChanges(false)
    }
  }, [currentResult, accepted, applyModel, model])

  const handleVerifyChangesComplete = useCallback((result: VerifyChangesResult) => {
    setChangesVerification(result)
    if (result.all_pass) {
      markComplete('apply')
      setHasFeedback(false)
    } else {
      setHasFeedback(true)
    }
  }, [markComplete])

  const handleApprove = useCallback(async () => {
    if (!currentResult?.review_id) return
    setIsApproving(true)
    try {
      await approveChanges(currentResult.review_id)
      queryClient.invalidateQueries({ queryKey: ['os-workflow-versions', workflow.id] })
    } catch (err) { console.error('Approve failed:', err) }
    finally { setIsApproving(false) }
  }, [currentResult, queryClient, workflow.id])



  // ─── render: history mode ──────────────────────────────────────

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

  // ─── render: stepper flow ──────────────────────────────────────

  return (
    <div className="space-y-4" data-testid="workflow-ai-review-panel">
      {/* Back + New Review */}
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setHasActiveReview(false)}
          className="inline-flex items-center gap-1.5 text-xs text-text-tertiary hover:text-accent-cyan transition-colors">
          <History size={14} /> Review history
        </button>
        <Button variant="secondary" size="sm" onClick={startReview} disabled={isStreaming}>
          {isStreaming ? 'Reviewing…' : 'New Review'}
        </Button>
      </div>

      {/* Stepper */}
      <ReviewStepper
        steps={STEPS}
        currentStep={currentStep}
        completedSteps={completedSteps}
        onStepClick={setCurrentStep}
      />

      {/* Step content — all steps stay mounted */}
      <div className="min-h-[200px]">
        {/* Step 1: Review — summary + recommendations */}
        <div style={currentStep !== 'review' ? { display: 'none' } : undefined}>
          <StepReview
            isStreaming={isStreaming} streamText={streamText} streamError={streamError}
            result={currentResult} workflow={workflow}
            accepted={accepted} toggleAccepted={toggleAccepted} verdicts={verdicts}
            startedAt={reviewStartedAt} sessionKey={serverSessionKey}
          />
        </div>

        {/* Step 2: Changes — generate + diffs */}
        <div style={currentStep !== 'changes' ? { display: 'none' } : undefined}>
          <StepGenerateChanges
            acceptedCount={accepted.size}
            model={applyModel}
            onModelChange={setApplyModel}
            onGenerate={handleGenerateChanges}
            isGenerating={isGeneratingChanges}
            progress={changesProgress}
            hasChanges={!!changesResult}
            hasFeedback={hasFeedback}
            iteration={iteration}
            startedAt={generateStartedAt}
            sessionKey={serverSessionKey}
          />
          {changesResult && (
            <div className="mt-4">
              <ChangesDiffViewer changes={changesResult} />
            </div>
          )}
        </div>

        {/* Step 3: Verify & Apply */}
        <div style={currentStep !== 'apply' ? { display: 'none' } : undefined}>
          {currentResult?.review_id && changesResult ? (
            <div className="space-y-4">
              <StepVerifyAndApply
                reviewId={currentResult.review_id}
                onVerificationComplete={handleVerifyChangesComplete}
                isVerified={isVerified}
                existingResult={changesVerification}
                progressText={serverProgress}
                sessionKey={serverSessionKey}
              />
              {isVerified && (
                <div className="rounded-xl border border-accent-green/30 bg-accent-green/5 p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">All changes verified</p>
                    <p className="text-xs text-text-secondary mt-0.5">
                      {changesResult.changes.length} file{changesResult.changes.length !== 1 ? 's' : ''} will be updated. This creates draft versions that can be published.
                    </p>
                  </div>
                  <Button variant="primary" size="sm" onClick={handleApprove} disabled={isApproving}>
                    {isApproving ? 'Applying…' : 'Apply All Changes'}
                  </Button>
                </div>
              )}
              {!isVerified && changesVerification && !changesVerification.error && (
                <div className="rounded-xl border border-accent-amber/30 bg-accent-amber/5 p-4 space-y-3">
                  <p className="text-sm font-semibold text-text-primary">Verification found issues</p>
                  <p className="text-xs text-text-secondary">
                    Go back to Step 2 and click "Regenerate" — the issues have been recorded as feedback
                    and the next generation attempt will address them.
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => setCurrentStep('changes')}>
                    Back to Changes
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-text-tertiary py-4">Generate changes first (Step 2).</p>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── History ─────────────────────────────────────────────────────────────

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
            className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-bg-tertiary/50 transition-colors">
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
