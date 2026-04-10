/**
 * AI review panel — streaming, model-driven review and apply for managed
 * OS definitions.
 *
 * Phase 4.4 first cut shipped a sync flow with a "stub apply" that wrote
 * the published content verbatim into a new draft. The hardening pass
 * replaces both phases with streaming variants and a real second-call
 * apply that asks the model to actually edit the content.
 *
 * Streaming UX:
 *   - Review phase: chunks accumulate into a char counter (the model is
 *     emitting JSON, not human prose, so the raw text isn't worth showing).
 *     A small "Reviewing… (N chars)" indicator gives the user live feedback.
 *   - Apply phase: chunks accumulate into a live preview pane. The CEO
 *     watches the edited body stream in. When the stream completes the
 *     draft is persisted server-side and the editor opens automatically.
 *
 * Constraints from the spec:
 *   - AI review must not directly mutate published definitions ✓ (apply
 *     creates a draft, never publishes)
 *   - results must still go through the diff/publish flow ✓ (the resulting
 *     draft opens in DraftEditorPanel via onDraftCreated)
 *   - if no recommendations are generated, show a clear "no suggestions"
 *     state ✓ (renders the notice + raw text when parsing failed)
 */
import { useState, useCallback, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { Card, CardContent, Button, Select, Badge, EmptyState } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { streamAiReview, streamAiApply } from '@/services/OsDefinitionService'
import type {
  AiReviewMode,
  AiReviewResult,
  AiRecommendation,
  AiApplyResult,
  OsDefinitionDetail,
} from '@/services/OsDefinitionService'

interface AiReviewPanelProps {
  detail: OsDefinitionDetail
  onClose: () => void
  /** Fired with the new draft version id after a successful apply. */
  onDraftCreated?: (versionId: string) => void
}

const MODE_OPTIONS: Array<{ value: AiReviewMode; label: string }> = [
  { value: 'default',  label: 'Default review' },
  { value: 'critique', label: 'Critique' },
  { value: 'tighten',  label: 'Tighten' },
]

const SCOPE_OPTIONS = [
  { value: 'none',      label: 'No evidence (logic only)' },
  { value: 'recent',    label: 'Recent evidence' },
  { value: 'all',       label: 'All evidence' },
  { value: 'specific',  label: 'Specific attempts' },
]

const KIND_LABEL: Record<AiRecommendation['kind'], string> = {
  edit_content:   'Edit',
  add_section:    'Add section',
  remove_section: 'Remove section',
  rewrite:        'Rewrite',
  note:           'Note',
}

type Phase = 'idle' | 'streaming' | 'done' | 'error'

export function AiReviewPanel({ detail, onClose, onDraftCreated }: AiReviewPanelProps) {
  const queryClient = useQueryClient()
  const [model, setModel] = useState<string | null>(null)
  const [mode, setMode] = useState<AiReviewMode>('default')
  const [scope, setScope] = useState<'recent' | 'all' | 'specific'>('recent')
  const [accepted, setAccepted] = useState<Set<string>>(new Set())

  // Review phase state
  const [reviewPhase, setReviewPhase] = useState<Phase>('idle')
  const [reviewResult, setReviewResult] = useState<AiReviewResult | null>(null)
  const [reviewProgress, setReviewProgress] = useState(0)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const reviewAbortRef = useRef<AbortController | null>(null)

  // Apply phase state
  const [applyPhase, setApplyPhase] = useState<Phase>('idle')
  const [applyPreview, setApplyPreview] = useState('')
  const [applyError, setApplyError] = useState<string | null>(null)
  const applyAbortRef = useRef<AbortController | null>(null)

  // Cancel any in-flight stream when the panel unmounts.
  useEffect(() => () => {
    reviewAbortRef.current?.abort()
    applyAbortRef.current?.abort()
  }, [])

  const startReview = useCallback(() => {
    reviewAbortRef.current?.abort()
    setReviewPhase('streaming')
    setReviewResult(null)
    setReviewProgress(0)
    setReviewError(null)
    setAccepted(new Set())

    reviewAbortRef.current = streamAiReview(
      detail.definition.id,
      { model, mode, scope },
      {
        onChunk: (text) => setReviewProgress((prev) => prev + text.length),
        onDone: (envelope) => {
          setReviewResult(envelope)
          setAccepted(new Set(envelope.recommendations.map((r) => r.id)))
          setReviewPhase('done')
        },
        onError: (message) => {
          setReviewError(message)
          setReviewPhase('error')
        },
      },
    )
  }, [detail.definition.id, model, mode, scope])

  const startApply = useCallback(() => {
    if (!reviewResult) return
    applyAbortRef.current?.abort()
    setApplyPhase('streaming')
    setApplyPreview('')
    setApplyError(null)

    const acceptedRecs = reviewResult.recommendations.filter((r) => accepted.has(r.id))
    applyAbortRef.current = streamAiApply(
      detail.definition.id,
      { recommendations: acceptedRecs, model },
      {
        onChunk: (text) => setApplyPreview((prev) => prev + text),
        onDone: ({ version }: AiApplyResult) => {
          setApplyPhase('done')
          queryClient.invalidateQueries({ queryKey: ['os-definition-detail', detail.definition.id] })
          queryClient.invalidateQueries({ queryKey: ['os-definition-versions', detail.definition.id] })
          onDraftCreated?.(version.id)
          onClose()
        },
        onError: (message) => {
          setApplyError(message)
          setApplyPhase('error')
        },
      },
    )
  }, [detail.definition.id, model, reviewResult, accepted, queryClient, onDraftCreated, onClose])

  const toggleAccepted = useCallback((id: string) => {
    setAccepted((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const recommendations = reviewResult?.recommendations ?? []
  const acceptedCount = accepted.size
  const isStreamingReview = reviewPhase === 'streaming'
  const isStreamingApply = applyPhase === 'streaming'
  const anyStreaming = isStreamingReview || isStreamingApply

  return (
    <Card>
      <CardContent className="p-4 space-y-4" data-testid="ai-review-panel">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-accent-magenta" />
            <h3 className="text-sm font-semibold text-text-primary">AI review</h3>
            {reviewResult?.source === 'stub' && <Badge variant="warning">stub</Badge>}
            {reviewResult?.source === 'llm' && (
              <Badge variant="success">{reviewResult.model ?? 'gateway default'}</Badge>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={anyStreaming}
            data-testid="ai-review-close"
          >
            Close
          </Button>
        </header>

        {/* Trigger controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3" data-testid="ai-review-controls">
          <ModelSelector value={model} onChange={setModel} placeholder="Gateway default" />
          <Select
            value={mode}
            options={MODE_OPTIONS}
            onChange={(v) => setMode(v as AiReviewMode)}
            placeholder="Review mode"
          />
          <Select
            value={scope}
            options={SCOPE_OPTIONS}
            onChange={(v) => setScope(v as 'recent' | 'all' | 'specific')}
            placeholder="Evidence scope"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="primary"
            size="sm"
            onClick={startReview}
            disabled={anyStreaming}
            data-testid="ai-review-run"
          >
            {isStreamingReview ? `Reviewing… (${reviewProgress} chars)` : 'Run review'}
          </Button>
          {reviewError && (
            <span className="text-xs text-accent-red" data-testid="ai-review-error">
              {reviewError}
            </span>
          )}
        </div>

        {/* Review results */}
        {reviewResult && reviewPhase === 'done' && (
          <ReviewResultBlock
            result={reviewResult}
            recommendations={recommendations}
            accepted={accepted}
            toggleAccepted={toggleAccepted}
          />
        )}

        {/* Apply controls — only after a successful review */}
        {reviewResult && reviewPhase === 'done' && recommendations.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
            <span className="text-xs text-text-tertiary">
              {acceptedCount} of {recommendations.length} accepted
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAccepted(new Set())}
                disabled={acceptedCount === 0 || isStreamingApply}
              >
                Clear
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={startApply}
                disabled={acceptedCount === 0 || isStreamingApply}
                data-testid="ai-review-apply"
              >
                {isStreamingApply
                  ? `Applying… (${applyPreview.length} chars)`
                  : `Apply with AI (${acceptedCount})`}
              </Button>
            </div>
          </div>
        )}

        {/* Apply live preview */}
        {(isStreamingApply || applyPhase === 'error') && (
          <div className="space-y-2" data-testid="ai-review-apply-preview">
            <p className="text-xs text-text-tertiary uppercase tracking-wide">
              {isStreamingApply ? 'Streaming edited body…' : 'Apply failed'}
            </p>
            <pre className="text-xs font-mono bg-bg-tertiary/30 rounded p-3 overflow-auto max-h-[40vh] whitespace-pre-wrap">
              {applyPreview || '(no chunks yet)'}
            </pre>
          </div>
        )}

        {applyError && (
          <p className="text-xs text-accent-red" data-testid="ai-apply-error">
            Failed to apply: {applyError}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

interface ReviewResultBlockProps {
  result: AiReviewResult
  recommendations: AiRecommendation[]
  accepted: Set<string>
  toggleAccepted: (id: string) => void
}

function ReviewResultBlock({ result, recommendations, accepted, toggleAccepted }: ReviewResultBlockProps) {
  // Parser failure: surface the raw model text so the user can see what
  // the model actually said and decide whether to retry / change model.
  if (recommendations.length === 0 && result.raw_text) {
    return (
      <div className="space-y-2" data-testid="ai-review-raw-text">
        <p className="text-xs text-accent-amber">
          {result.notice ?? 'Model returned text but no parseable recommendations envelope.'}
        </p>
        <pre className="text-xs font-mono bg-bg-tertiary/30 rounded p-3 overflow-auto max-h-[40vh] whitespace-pre-wrap">
          {result.raw_text}
        </pre>
      </div>
    )
  }

  if (recommendations.length === 0) {
    return (
      <EmptyState
        message={result.source === 'stub' ? 'AI review unavailable' : 'No suggestions'}
        description={result.notice ?? 'The model returned an empty recommendation list.'}
      />
    )
  }

  return (
    <ul className="space-y-2" data-testid="ai-review-recommendations">
      {recommendations.map((rec) => {
        const isAccepted = accepted.has(rec.id)
        return (
          <li
            key={rec.id}
            className="rounded-lg border border-border bg-bg-tertiary/20 p-3"
            data-testid={`ai-review-rec-${rec.id}`}
          >
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={isAccepted}
                onChange={() => toggleAccepted(rec.id)}
                aria-label={`Accept ${rec.title}`}
                className="mt-1 h-4 w-4 rounded border-border bg-bg-tertiary text-accent-cyan focus:ring-accent-cyan/50 focus:ring-2 accent-accent-cyan"
                data-testid={`ai-review-rec-${rec.id}-checkbox`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <Badge variant="info">{KIND_LABEL[rec.kind]}</Badge>
                  <span className="text-sm font-semibold text-text-primary">{rec.title}</span>
                </div>
                {rec.description && (
                  <p className="text-xs text-text-secondary leading-relaxed">{rec.description}</p>
                )}
                {rec.target && (
                  <p className="text-xs text-text-tertiary mt-1">
                    <span className="font-mono">{rec.target}</span>
                  </p>
                )}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
