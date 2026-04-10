/**
 * Workflow AI review panel — CLI agent-based 3-step pipeline.
 *
 * Step 1: Review — CLI agent reads files, traces execution, reports findings
 * Step 2: Changes — same session, agent edits files and runs tests
 * Step 3: Verify & Apply — independent agent verifies, user approves
 *
 * All operations dispatch to CLI agents (Claude Code/Codex/Cursor).
 * Fire-and-forget with polling. Cross-device compatible.
 */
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
import { LlmOperationCard } from './LlmOperationCard'
import {
  startCliReview, startCliApply, startCliVerify,
  listWorkflowReviews, getWorkflowReview, approveChanges,
} from '@/services/OsWorkflowService'
import { getEngineModels } from '@/services/ProjectService'
import type {
  OsWorkflowDetail, WorkflowReviewSummary, VerifyReviewVerdict,
} from '@/services/OsWorkflowService'
import type { AiReviewMode } from '@/services/OsDefinitionService'

interface Props { workflow: OsWorkflowDetail }

const STEPS: StepDef[] = [
  { key: 'review',  label: 'Review' },
  { key: 'changes', label: 'Changes' },
  { key: 'apply',   label: 'Verify & Apply' },
]

const ENGINE_OPTIONS = [
  { value: 'claude-code', label: 'Claude Code' },
  { value: 'cursor', label: 'Cursor' },
]

export function WorkflowAiReviewPanel({ workflow }: Props) {
  const queryClient = useQueryClient()
  const [hasActiveReview, setHasActiveReview] = useState(false)
  const [currentStep, setCurrentStep] = useState('review')
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set())

  // Engine + model
  const [engine, setEngine] = useState('claude-code')
  const [model, setModel] = useState<string | null>(null)

  // Active review
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null)
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
  const [verdicts] = useState<Record<string, VerifyReviewVerdict>>({})

  // Engine models for selector
  const engineModelsQuery = useQuery({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })
  const engineModels = (engineModelsQuery.data as Record<string, any[]>)?.[engine] ?? []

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

  // Sync polled data into completed steps
  useEffect(() => {
    if (!review) return
    const done = new Set<string>()
    if (review.status === 'completed' && recommendations.length > 0) {
      done.add('review')
      setAccepted(new Set(recommendations.map((r: any) => r.id)))
    }
    if (review.changes) done.add('changes')
    if (verifyResult?.all_pass) done.add('apply')
    if (done.size > 0) setCompletedSteps(done)
  }, [review, recommendations, verifyResult])

  // ─── handlers ──────────────────────────────────────────────────

  const handleStartReview = useCallback(async () => {
    try {
      const result = await startCliReview(workflow.id, { engine, model })
      setActiveReviewId(result.review_id)
      setHasActiveReview(true)
      setCurrentStep('review')
      setCompletedSteps(new Set())
      setAccepted(new Set())
    } catch (err) { console.error('Start review failed:', err) }
  }, [workflow.id, engine, model])

  const handleStartApply = useCallback(async () => {
    if (!activeReviewId) return
    try {
      await startCliApply(activeReviewId, [...accepted], { engine, model })
    } catch (err) { console.error('Start apply failed:', err) }
  }, [activeReviewId, accepted, engine, model])

  const handleStartVerify = useCallback(async () => {
    if (!activeReviewId) return
    try {
      await startCliVerify(activeReviewId, { engine, model })
    } catch (err) { console.error('Start verify failed:', err) }
  }, [activeReviewId, engine, model])

  const handleApprove = useCallback(async () => {
    if (!activeReviewId) return
    try {
      await approveChanges(activeReviewId)
      queryClient.invalidateQueries({ queryKey: ['os-workflow-versions', workflow.id] })
    } catch (err) { console.error('Approve failed:', err) }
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
      setAccepted(new Set(r.recommendations.map((rec: any) => rec.id)))
    }
    if (r.changes) { done.add('changes'); setCurrentStep('changes') }
    else setCurrentStep('review')
    if (r.verify_changes?.all_pass) done.add('apply')
    setCompletedSteps(done)
  }, [])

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
            <p className="text-xs text-text-secondary">
              A CLI agent reviews this workflow by reading the actual source files, tracing the execution flow, and identifying issues.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select value={engine} onChange={(e) => setEngine(e.target.value)}
                className="text-xs bg-bg-tertiary text-text-primary border border-border rounded-md px-3 py-2">
                {ENGINE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {engineModels.length > 0 && (
                <select value={model ?? ''} onChange={(e) => setModel(e.target.value || null)}
                  className="text-xs bg-bg-tertiary text-text-primary border border-border rounded-md px-3 py-2">
                  <option value="">Default model</option>
                  {engineModels.map((m: any) => <option key={m.id ?? m} value={m.id ?? m}>{m.label ?? m.id ?? m}</option>)}
                </select>
              )}
            </div>
            <Button variant="primary" size="sm" onClick={handleStartReview} data-testid="workflow-ai-review-run">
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
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => { setHasActiveReview(false); setActiveReviewId(null) }}
          className="inline-flex items-center gap-1.5 text-xs text-text-tertiary hover:text-accent-cyan transition-colors">
          <History size={14} /> Review history
        </button>
        <div className="flex items-center gap-2">
          <select value={engine} onChange={(e) => setEngine(e.target.value)}
            className="text-[11px] bg-bg-tertiary text-text-primary border border-border rounded-md px-2 py-1">
            {ENGINE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <Button variant="secondary" size="sm" onClick={handleStartReview}>
            New Review
          </Button>
        </div>
      </div>

      <ReviewStepper steps={STEPS} currentStep={currentStep} completedSteps={completedSteps} onStepClick={setCurrentStep} />

      <div className="min-h-[200px]">
        {/* Step 1: Review */}
        <div style={currentStep !== 'review' ? { display: 'none' } : undefined}>
          {isRunning && (
            <LlmOperationCard
              label={`Reviewing ${workflow.title}…`}
              startedAt={review?.created_at}
              progressText={review?.progress_text}
              sessionKey={review?.session_key}
            />
          )}
          {!isRunning && review && (
            <StepReview
              isStreaming={false} streamText="" streamError={review?.error_message ?? null}
              result={review ? {
                workflow_id: review.workflow_id, workflow_title: workflow.title,
                model: review.model, mode: (review.mode ?? 'default') as AiReviewMode,
                source: (review.source ?? 'cli') as any,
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
              />

              {/* Verify button — dispatches CLI agent */}
              {!isVerified && !review?.progress_text?.startsWith('Verifying') && (
                <div className="flex items-center gap-3">
                  <select value={engine} onChange={(e) => setEngine(e.target.value)}
                    className="text-[11px] bg-bg-tertiary text-text-primary border border-border rounded-md px-2 py-1">
                    {ENGINE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <Button variant="primary" size="sm" onClick={handleStartVerify}>
                    Verify Changes
                  </Button>
                </div>
              )}

              {review?.progress_text?.startsWith('Verifying') && (
                <LlmOperationCard
                  label="Verifying changes…"
                  progressText={review.progress_text}
                  sessionKey={review.session_key}
                />
              )}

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

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}
