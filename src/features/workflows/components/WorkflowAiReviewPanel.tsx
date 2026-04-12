// Workflow AI review panel — CLI agent-based 3-step pipeline.
// Orchestrates Review → Changes → Verify & Apply using CLI agents (Claude Code/Codex/Cursor).
// Fire-and-forget dispatch with polling. Cross-device compatible.
import { useState, useCallback, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles, Loader2, CheckCircle2, XCircle, ChevronRight, History } from 'lucide-react'
import { Card, CardContent, Button, Badge, EmptyState } from '@/components/ui'
import { ReviewStepper } from './ReviewStepper'
import type { StepDef } from './ReviewStepper'
import { StepReview } from './StepReview'
import { StepGenerateChanges } from './StepGenerateChanges'
import { StepVerifyAndApply } from './StepVerifyAndApply'
import { ChangesDiffViewer } from './ChangesDiffViewer'
import { CliReviewTaskCard } from './CliReviewTaskCard'
import {
  startCliReview, startCliApply, startCliVerify,
  listWorkflowReviews, getWorkflowReview, approveChanges,
} from '@/services/OsWorkflowService'
import { getEngineModels } from '@/services/ProjectService'
import type { EngineModelsMap, EngineModel } from '@/types/project'
import type {
  OsWorkflowDetail, WorkflowReviewSummary, VerifyReviewVerdict,
  WorkflowAiRecommendation,
} from '@/services/OsWorkflowService'
import type { AiReviewMode, AiReviewSource } from '@/services/OsDefinitionService'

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

/** Workflow-scoped AI review panel with 3-step CLI agent pipeline. */
export function WorkflowAiReviewPanel({ workflow }: Props) {
  const queryClient = useQueryClient()
  const [hasActiveReview, setHasActiveReview] = useState(false)
  const [currentStep, setCurrentStep] = useState('review')
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set())

  // Engine + model + review mode
  const [engine, setEngine] = useState('claude-code')
  const [model, setModel] = useState<string | null>(null)
  const [mode, setMode] = useState<AiReviewMode>('default')

  // Active review
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
  const [verdicts] = useState<Record<string, VerifyReviewVerdict>>({})

  // Engine models for selector
  const engineModelsQuery = useQuery<EngineModelsMap>({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })
  const engineModels: EngineModel[] = engineModelsQuery.data?.[engine] ?? []

  // History
  const historyQuery = useQuery({
    queryKey: ['os-workflow-reviews', workflow.id],
    queryFn: () => listWorkflowReviews(workflow.id),
  })

  // Poll active review for status
  const reviewPollQuery = useQuery({
    queryKey: ['os-workflow-review-poll', activeReviewId],
    queryFn: () => getWorkflowReview(activeReviewId!),
    enabled: !!activeReviewId && hasActiveReview,
    refetchInterval: 5000,
  })

  const review = reviewPollQuery.data?.review
  const isRunning = review?.status === 'running'
  const isGenerating = review?.status === 'generating'
  const recommendations = review?.recommendations ?? []
  const changes = review?.changes
  const verifyResult = review?.verify_changes
  const isVerified = verifyResult?.all_pass === true
  const hasFeedback = !!review?.changes && verifyResult && !verifyResult.all_pass
  const isVerifying = !!review?.progress_text?.startsWith('Verifying')

  // Derive which step is actively running for the task card
  const isStepRunning = isRunning || isGenerating || isVerifying
  const activeTaskId = activeReviewId
    ? isVerifying ? `verify-${activeReviewId.slice(0, 8)}`
    : isGenerating ? `apply-${activeReviewId.slice(0, 8)}`
    : `review-${activeReviewId.slice(0, 8)}`
    : null

  // Sync polled data into completed steps
  useEffect(() => {
    if (!review) return
    const done = new Set<string>()
    if (review.status === 'completed' && recommendations.length > 0) {
      done.add('review')
      setAccepted(new Set(recommendations.map((r: WorkflowAiRecommendation) => r.id)))
    }
    if (review.changes) done.add('changes')
    if (verifyResult?.all_pass) done.add('apply')
    if (done.size > 0) setCompletedSteps(done)
  }, [review, recommendations, verifyResult])

  // ─── handlers ──────────────────────────────────────────────────

  const handleStartReview = useCallback(async () => {
    setActionError(null)
    try {
      const result = await startCliReview(workflow.id, { engine, model, mode })
      setActiveReviewId(result.review_id)
      setHasActiveReview(true)
      setCurrentStep('review')
      setCompletedSteps(new Set())
      setAccepted(new Set())
    } catch (err) { setActionError(`Start review failed: ${(err as Error).message}`) }
  }, [workflow.id, engine, model, mode])

  const handleStartApply = useCallback(async () => {
    if (!activeReviewId) return
    setActionError(null)
    try {
      await startCliApply(activeReviewId, [...accepted], { engine, model })
    } catch (err) { setActionError(`Apply failed: ${(err as Error).message}`) }
  }, [activeReviewId, accepted, engine, model])

  const handleStartVerify = useCallback(async () => {
    if (!activeReviewId) return
    setActionError(null)
    try {
      await startCliVerify(activeReviewId, { engine, model })
    } catch (err) { setActionError(`Verify failed: ${(err as Error).message}`) }
  }, [activeReviewId, engine, model])

  const handleApprove = useCallback(async () => {
    if (!activeReviewId) return
    setActionError(null)
    try {
      await approveChanges(activeReviewId)
      queryClient.invalidateQueries({ queryKey: ['os-workflow-versions', workflow.id] })
    } catch (err) { setActionError(`Approve failed: ${(err as Error).message}`) }
  }, [activeReviewId, queryClient, workflow.id])

  const toggleAccepted = useCallback((id: string) => {
    setAccepted((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }, [])

  const loadReview = useCallback(async (reviewId: string) => {
    setActiveReviewId(reviewId)
    setHasActiveReview(true)
    const done = new Set<string>()
    const { review: r } = await getWorkflowReview(reviewId)
    if (r.recommendations?.length) {
      done.add('review')
      setAccepted(new Set(r.recommendations.map((rec: WorkflowAiRecommendation) => rec.id)))
    }
    if (r.changes) { done.add('changes'); setCurrentStep('changes') }
    else setCurrentStep('review')
    if (r.verify_changes?.all_pass) done.add('apply')
    setCompletedSteps(done)
  }, [])

  // Resolve current step's action handler for the task card start button
  const stepStartHandler = currentStep === 'review' ? handleStartReview
    : currentStep === 'changes' ? handleStartApply
    : handleStartVerify

  const stepStartLabel = currentStep === 'review' ? (hasActiveReview ? 'New Review' : 'Run Review')
    : currentStep === 'changes' ? `Generate Changes (${accepted.size})`
    : 'Verify Changes'

  // ─── render: history mode ──────────────────────────────────────

  if (!hasActiveReview) {
    return (
      <div className="space-y-4" data-testid="workflow-ai-review-panel">
        <CliReviewTaskCard
          title="AI Review"
          engine={engine}
          onEngineChange={setEngine}
          model={model}
          onModelChange={setModel}
          engineModels={engineModels}
          isRunning={false}
          onStart={handleStartReview}
          startLabel="Run Review"
          startTestId="workflow-ai-review-run"
        />
        <ModeSelector mode={mode} onChange={setMode} disabled={false} />
        <ReviewHistory reviews={historyQuery.data?.reviews ?? []} isLoading={historyQuery.isLoading} onSelect={loadReview} />
      </div>
    )
  }

  // ─── render: stepper flow ──────────────────────────────────────

  return (
    <div className="space-y-4" data-testid="workflow-ai-review-panel">
      {/* Persistent task card — always visible */}
      <CliReviewTaskCard
        title={isRunning ? `Reviewing ${workflow.title}…`
          : isGenerating ? 'Applying changes…'
          : isVerifying ? 'Verifying changes…'
          : `AI Review — ${STEPS.find(s => s.key === currentStep)?.label ?? 'Review'}`}
        engine={engine}
        onEngineChange={setEngine}
        model={model}
        onModelChange={setModel}
        engineModels={engineModels}
        isRunning={isStepRunning}
        onStart={stepStartHandler}
        startLabel={stepStartLabel}
        startedAt={isStepRunning ? review?.created_at : null}
        progressText={review?.progress_text}
        taskId={activeTaskId}
        disabled={currentStep === 'changes' && accepted.size === 0}
      />

      <ModeSelector mode={mode} onChange={setMode} disabled={isStepRunning} />

      {/* Back to history link */}
      <button type="button" onClick={() => { setHasActiveReview(false); setActiveReviewId(null) }}
        className="inline-flex items-center gap-1.5 text-xs text-text-tertiary hover:text-accent-cyan transition-colors">
        <History size={14} /> Review history
      </button>

      <ReviewStepper steps={STEPS} currentStep={currentStep} completedSteps={completedSteps} onStepClick={setCurrentStep} />

      {actionError && (
        <div className="rounded-xl border border-accent-red/30 bg-accent-red/5 px-4 py-3 flex items-center justify-between">
          <p className="text-xs text-accent-red">{actionError}</p>
          <button type="button" onClick={() => setActionError(null)} className="text-accent-red/60 hover:text-accent-red text-xs ml-3">Dismiss</button>
        </div>
      )}

      <div className="min-h-[200px]">
        {/* Step 1: Review */}
        <div style={currentStep !== 'review' ? { display: 'none' } : undefined}>
          {!isRunning && review && (
            <StepReview
              isStreaming={false} streamText="" streamError={review?.error_message ?? null}
              result={review ? {
                workflow_id: review.workflow_id, workflow_title: workflow.title,
                model: review.model, mode: (review.mode ?? 'default') as AiReviewMode,
                source: (review.source ?? 'cli') as AiReviewSource,
                generated_at: review.completed_at ?? review.created_at,
                recommendations: review.recommendations ?? [],
                raw_text: review.raw_text, usage: review.usage,
                notice: review.error_message, evidence_summary: null,
                review_id: review.id, report_markdown: review.report_markdown ?? undefined,
              } : null}
              workflow={workflow} accepted={accepted} toggleAccepted={toggleAccepted} verdicts={verdicts}
            />
          )}
        </div>

        {/* Step 2: Changes */}
        <div style={currentStep !== 'changes' ? { display: 'none' } : undefined}>
          <StepGenerateChanges
            acceptedCount={accepted.size}
            model={model}
            onModelChange={setModel}
            onGenerate={handleStartApply}
            isGenerating={isGenerating ?? false}
            progress={review?.progress_text ?? ''}
            hasChanges={!!changes}
            hasFeedback={hasFeedback ?? false}
            iteration={changes?.iteration}
            startedAt={isGenerating ? review?.created_at : null}
            sessionKey={review?.session_key}
            engine={engine}
            taskId={activeReviewId ? `apply-${activeReviewId.slice(0, 8)}` : null}
          />
          {changes && (
            <div className="mt-4">
              <ChangesDiffViewer changes={changes} />
            </div>
          )}
        </div>

        {/* Step 3: Verify & Apply */}
        <div style={currentStep !== 'apply' ? { display: 'none' } : undefined}>
          {activeReviewId && changes ? (
            <div className="space-y-4">
              <StepVerifyAndApply
                reviewId={activeReviewId}
                onVerificationComplete={() => {}}
                isVerified={isVerified}
                existingResult={verifyResult}
                progressText={review?.progress_text}
                sessionKey={review?.session_key}
                engine={engine}
                taskId={activeReviewId ? `verify-${activeReviewId.slice(0, 8)}` : null}
              />

              {isVerified && (
                <div className="rounded-xl border border-accent-green/30 bg-accent-green/5 p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">All changes verified</p>
                    <p className="text-xs text-text-secondary mt-0.5">
                      {changes.total_definitions} file{changes.total_definitions !== 1 ? 's' : ''} will be updated as draft versions.
                    </p>
                  </div>
                  <Button variant="primary" size="sm" onClick={handleApprove}>
                    Apply All Changes
                  </Button>
                </div>
              )}

              {hasFeedback && (
                <div className="rounded-xl border border-accent-amber/30 bg-accent-amber/5 p-4 space-y-3">
                  <p className="text-sm font-semibold text-text-primary">Verification found issues</p>
                  <p className="text-xs text-text-secondary">
                    Go back to Step 2 and click "Regenerate" — the issues have been recorded as feedback.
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

/** Review history list — shows past reviews with status badges. */
function ReviewHistory({ reviews, isLoading, onSelect }: {
  reviews: WorkflowReviewSummary[]; isLoading: boolean; onSelect: (id: string) => void
}) {
  if (isLoading) return <div className="animate-pulse space-y-2">{[0,1,2].map(i => <div key={i} className="h-12 rounded-xl bg-bg-tertiary" />)}</div>
  if (reviews.length === 0) return <EmptyState icon={Sparkles} message="No reviews yet" description="Run your first CLI review above." />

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
                <span className="text-xs font-medium text-text-primary">{r.source ?? 'cli'} review</span>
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

function ModeSelector({ mode, onChange, disabled }: { mode: AiReviewMode; onChange: (m: AiReviewMode) => void; disabled: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-text-tertiary">Review type</span>
      <div className="flex gap-1">
        {MODE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
              mode === opt.value
                ? 'bg-accent-cyan/15 text-accent-cyan border border-accent-cyan/30'
                : 'bg-bg-tertiary text-text-secondary border border-transparent hover:border-border hover:text-text-primary'
            } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}
