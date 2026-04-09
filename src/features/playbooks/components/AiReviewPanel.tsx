/**
 * AI review panel — triggers a model-driven review of a definition's
 * current published content, displays structured recommendations with
 * per-item accept/reject affordances, and applies the approved set as a
 * new draft via createAiDraft.
 *
 * Phase 4.4. Replaces the Phase 2.4 stub envelope path on the frontend.
 *
 * Constraints from the spec:
 *   - AI review must not directly mutate published definitions ✓ (ai-draft
 *     creates a draft, never publishes)
 *   - results must still go through the diff/publish flow ✓ (the resulting
 *     draft is queryable via the existing Versions tab and editable via
 *     DraftEditorPanel — which Phase 4.3 wired)
 *   - if no recommendations are generated, show a clear "no suggestions"
 *     state ✓ (renders the notice or an explicit empty card)
 */
import { useState, useMemo, useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { Card, CardContent, Button, Select, Badge, ListSkeleton, EmptyState } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { reviewDefinition, createAiDraft } from '@/services/OsDefinitionService'
import type {
  AiReviewMode,
  AiReviewResult,
  AiRecommendation,
  OsDefinitionDetail,
} from '@/services/OsDefinitionService'

interface AiReviewPanelProps {
  detail: OsDefinitionDetail
  onClose: () => void
  /** Optional callback fired after a draft is successfully created. */
  onDraftCreated?: (versionId: string) => void
}

const MODE_OPTIONS: Array<{ value: AiReviewMode; label: string }> = [
  { value: 'default',  label: 'Default review' },
  { value: 'critique', label: 'Critique' },
  { value: 'tighten',  label: 'Tighten' },
]

const SCOPE_OPTIONS = [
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

export function AiReviewPanel({ detail, onClose, onDraftCreated }: AiReviewPanelProps) {
  const queryClient = useQueryClient()
  const [model, setModel] = useState<string | null>(null)
  const [mode, setMode] = useState<AiReviewMode>('default')
  const [scope, setScope] = useState<'recent' | 'all' | 'specific'>('recent')
  const [accepted, setAccepted] = useState<Set<string>>(new Set())

  const reviewMutation = useMutation({
    mutationFn: () => reviewDefinition(detail.definition.id, { model, mode, scope }),
    onSuccess: (result: AiReviewResult) => {
      // Reset accepted set when a new review lands so old picks don't carry over.
      setAccepted(new Set(result.recommendations.map((r) => r.id)))
    },
  })

  const draftMutation = useMutation({
    mutationFn: () => {
      if (!reviewMutation.data) throw new Error('no review result')
      return createAiDraft(detail.definition.id, {
        content_body: detail.current_version?.content_body ?? '',
        applied_recommendation_ids: Array.from(accepted),
        change_summary: `AI review (${mode}) — ${accepted.size} suggestion(s) accepted`,
      })
    },
    onSuccess: ({ version }) => {
      queryClient.invalidateQueries({ queryKey: ['os-definition-versions', detail.definition.id] })
      queryClient.invalidateQueries({ queryKey: ['os-definition-detail', detail.definition.id] })
      onDraftCreated?.(version.id)
      onClose()
    },
  })

  const result = reviewMutation.data
  const recommendations = result?.recommendations ?? []

  const toggleAccepted = useCallback((id: string) => {
    setAccepted((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const acceptedCount = useMemo(() => accepted.size, [accepted])

  return (
    <Card>
      <CardContent className="p-4 space-y-4" data-testid="ai-review-panel">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-accent-magenta" />
            <h3 className="text-sm font-semibold text-text-primary">AI review</h3>
            {result?.source === 'stub' && (
              <Badge variant="warning">stub</Badge>
            )}
            {result?.source === 'llm' && (
              <Badge variant="success">{result.model ?? 'gateway default'}</Badge>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={onClose} data-testid="ai-review-close">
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

        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => reviewMutation.mutate()}
            disabled={reviewMutation.isPending}
            data-testid="ai-review-run"
          >
            {reviewMutation.isPending ? 'Reviewing…' : 'Run review'}
          </Button>
          {reviewMutation.error && (
            <span className="text-xs text-accent-red" data-testid="ai-review-error">
              {(reviewMutation.error as Error).message}
            </span>
          )}
        </div>

        {/* Results */}
        {reviewMutation.isPending && <ListSkeleton rows={3} />}

        {result && !reviewMutation.isPending && (
          <ResultBlock
            result={result}
            recommendations={recommendations}
            accepted={accepted}
            toggleAccepted={toggleAccepted}
          />
        )}

        {/* Apply controls */}
        {result && recommendations.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
            <span className="text-xs text-text-tertiary">
              {acceptedCount} of {recommendations.length} accepted
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAccepted(new Set())}
                disabled={acceptedCount === 0}
              >
                Clear
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => draftMutation.mutate()}
                disabled={acceptedCount === 0 || draftMutation.isPending}
                data-testid="ai-review-apply"
              >
                {draftMutation.isPending ? 'Creating draft…' : `Apply selected (${acceptedCount})`}
              </Button>
            </div>
          </div>
        )}

        {draftMutation.error && (
          <p className="text-xs text-accent-red" data-testid="ai-draft-error">
            Failed to create draft: {(draftMutation.error as Error).message}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

interface ResultBlockProps {
  result: AiReviewResult
  recommendations: AiRecommendation[]
  accepted: Set<string>
  toggleAccepted: (id: string) => void
}

function ResultBlock({ result, recommendations, accepted, toggleAccepted }: ResultBlockProps) {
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
