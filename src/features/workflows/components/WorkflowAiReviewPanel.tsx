/**
 * Workflow-scoped AI review panel — Phase 4 hardening Piece B5.
 *
 * Mirrors the playbook AiReviewPanel UX (model selector, mode/scope,
 * streaming progress, accept toggles) but operates on the entire
 * workflow cluster via streamWorkflowReview. Recommendations are
 * grouped by `target_definition_id` so the user sees which member
 * each suggestion applies to. Apply is intentionally a per-member
 * link out to the existing /playbooks/:id surface — applying edits
 * across multiple definitions atomically is out of scope for B5.
 */
import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles, ExternalLink } from 'lucide-react'
import { Card, CardContent, Button, Select, Badge, EmptyState } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { streamWorkflowReview } from '@/services/OsWorkflowService'
import type {
  WorkflowAiReviewResult,
  WorkflowAiRecommendation,
  OsWorkflowDetail,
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

const KIND_LABEL: Record<WorkflowAiRecommendation['kind'], string> = {
  edit_content:   'Edit',
  add_section:    'Add section',
  remove_section: 'Remove section',
  rewrite:        'Rewrite',
  note:           'Note',
}

type Phase = 'idle' | 'streaming' | 'done' | 'error'

interface RecGroup {
  key: string                    // definition_id or 'unattributed'
  memberTitle: string
  memberKey: string | null
  definitionId: string | null
  recs: WorkflowAiRecommendation[]
}

export function WorkflowAiReviewPanel({ workflow }: Props) {
  const [model, setModel] = useState<string | null>(null)
  const [mode, setMode] = useState<AiReviewMode>('default')
  const [scope, setScope] = useState<'none' | 'recent' | 'all'>('none')
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
  const [showRaw, setShowRaw] = useState(false)

  const [phase, setPhase] = useState<Phase>('idle')
  const [result, setResult] = useState<WorkflowAiReviewResult | null>(null)
  const [streamText, setStreamText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => () => { abortRef.current?.abort() }, [])

  const startReview = useCallback(() => {
    abortRef.current?.abort()
    setPhase('streaming')
    setResult(null)
    setStreamText('')
    setError(null)
    setAccepted(new Set())

    abortRef.current = streamWorkflowReview(
      workflow.id,
      { model, mode, scope },
      {
        onChunk: (text) => setStreamText((prev) => prev + text),
        onDone: (envelope) => {
          setResult(envelope)
          setAccepted(new Set(envelope.recommendations.map((r) => r.id)))
          setPhase('done')
        },
        onError: (message) => {
          setError(message)
          setPhase('error')
        },
      },
    )
  }, [workflow.id, model, mode, scope])

  const toggleAccepted = useCallback((id: string) => {
    setAccepted((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Build a lookup so we can label recommendations with their member's title.
  const memberById = useMemo(() => {
    const byId = new Map<string, OsWorkflowDetail['members'][number]>()
    const byKey = new Map<string, OsWorkflowDetail['members'][number]>()
    for (const m of workflow.members) {
      if (m.definition_id) byId.set(m.definition_id, m)
      byKey.set(m.key, m)
    }
    return { byId, byKey }
  }, [workflow.members])

  // Group recommendations by target definition.
  const grouped = useMemo<RecGroup[]>(() => {
    if (!result) return []
    const buckets = new Map<string, RecGroup>()
    for (const rec of result.recommendations) {
      let member = rec.target_definition_id ? memberById.byId.get(rec.target_definition_id) : undefined
      if (!member && rec.target_definition_key) member = memberById.byKey.get(rec.target_definition_key)
      const key = member?.definition_id ?? rec.target_definition_id ?? rec.target_definition_key ?? 'unattributed'
      if (!buckets.has(key)) {
        buckets.set(key, {
          key,
          memberTitle: member?.title ?? rec.target_definition_key ?? 'Unattributed',
          memberKey: member?.key ?? rec.target_definition_key ?? null,
          definitionId: member?.definition_id ?? rec.target_definition_id ?? null,
          recs: [],
        })
      }
      buckets.get(key)!.recs.push(rec)
    }
    return [...buckets.values()]
  }, [result, memberById])

  const recommendations = result?.recommendations ?? []
  const isStreaming = phase === 'streaming'

  return (
    <Card>
      <CardContent className="p-4 space-y-4" data-testid="workflow-ai-review-panel">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-accent-magenta" />
            <h3 className="text-sm font-semibold text-text-primary">Workflow AI review</h3>
            {result?.source === 'stub' && <Badge variant="warning">stub</Badge>}
            {result?.source === 'llm' && (
              <Badge variant="success">{result.model ?? 'gateway default'}</Badge>
            )}
          </div>
        </header>

        <p className="text-xs text-text-tertiary">
          Reviews every member of <span className="font-medium text-text-secondary">{workflow.title}</span> in
          a single LLM call. Recommendations are grouped by the constituent definition they target so
          you can act on them one at a time from the playbooks detail page.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
            onChange={(v) => setScope(v as 'none' | 'recent' | 'all')}
            placeholder="Evidence scope"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="primary"
            size="sm"
            onClick={startReview}
            disabled={isStreaming}
            data-testid="workflow-ai-review-run"
          >
            {isStreaming ? `Reviewing… (${streamText.length} chars)` : 'Run review'}
          </Button>
          {error && (
            <span className="text-xs text-accent-red" data-testid="workflow-ai-review-error">
              {error}
            </span>
          )}
        </div>

        {/* Live streaming output */}
        {isStreaming && streamText && (
          <div data-testid="workflow-ai-review-stream-preview">
            <p className="text-[11px] uppercase tracking-wide text-text-tertiary mb-1">Streaming response…</p>
            <pre className="text-[11px] font-mono text-text-secondary whitespace-pre-wrap max-h-60 overflow-auto rounded-md bg-bg-tertiary/30 p-3">
              {streamText}
            </pre>
          </div>
        )}

        {result && phase === 'done' && (
          <ResultBlock
            result={result}
            grouped={grouped}
            recommendationCount={recommendations.length}
            accepted={accepted}
            toggleAccepted={toggleAccepted}
          />
        )}

        {/* Raw response toggle — always available after a review completes */}
        {result && phase === 'done' && (streamText || result.raw_text) && (
          <div className="pt-2 border-t border-border/40">
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="text-[11px] text-text-tertiary hover:text-accent-cyan transition-colors"
              data-testid="workflow-ai-review-toggle-raw"
            >
              {showRaw ? 'Hide raw response' : 'Show raw response'}
            </button>
            {showRaw && (
              <pre
                className="mt-2 text-[11px] font-mono text-text-secondary whitespace-pre-wrap max-h-[50vh] overflow-auto rounded-md bg-bg-tertiary/30 p-3"
                data-testid="workflow-ai-review-raw-output"
              >
                {streamText || result.raw_text || '(no raw text captured)'}
              </pre>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

interface ResultBlockProps {
  result: WorkflowAiReviewResult
  grouped: RecGroup[]
  recommendationCount: number
  accepted: Set<string>
  toggleAccepted: (id: string) => void
}

function ResultBlock({ result, grouped, recommendationCount, accepted, toggleAccepted }: ResultBlockProps) {
  if (recommendationCount === 0 && result.raw_text) {
    return (
      <div className="space-y-2" data-testid="workflow-ai-review-raw-text">
        <p className="text-xs text-accent-amber">
          {result.notice ?? 'Model returned text but no parseable recommendations envelope.'}
        </p>
        <pre className="text-xs font-mono bg-bg-tertiary/30 rounded p-3 overflow-auto max-h-[40vh] whitespace-pre-wrap">
          {result.raw_text}
        </pre>
      </div>
    )
  }

  if (recommendationCount === 0) {
    return (
      <EmptyState
        message={result.source === 'stub' ? 'AI review unavailable' : 'No suggestions'}
        description={result.notice ?? 'The model returned an empty recommendation list.'}
      />
    )
  }

  return (
    <div className="space-y-4" data-testid="workflow-ai-review-grouped">
      {grouped.map((group) => (
        <section key={group.key} data-testid={`workflow-rec-group-${group.key}`}>
          <header className="flex items-center gap-2 mb-2">
            <h4 className="text-sm font-semibold text-text-primary">{group.memberTitle}</h4>
            {group.memberKey && (
              <span className="text-[11px] font-mono text-text-tertiary">{group.memberKey}</span>
            )}
            <span className="text-[11px] text-text-tertiary">· {group.recs.length} suggestion{group.recs.length !== 1 ? 's' : ''}</span>
            {group.definitionId && (
              <Link
                to={`/playbooks/${group.definitionId}`}
                className="ml-auto inline-flex items-center gap-1 text-[11px] text-accent-cyan hover:underline"
              >
                Open in playbooks <ExternalLink size={11} />
              </Link>
            )}
          </header>
          <ul className="space-y-2">
            {group.recs.map((rec) => {
              const isAccepted = accepted.has(rec.id)
              return (
                <li
                  key={rec.id}
                  className="rounded-lg border border-border bg-bg-tertiary/20 p-3"
                  data-testid={`workflow-rec-${rec.id}`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isAccepted}
                      onChange={() => toggleAccepted(rec.id)}
                      aria-label={`Accept ${rec.title}`}
                      className="mt-1 h-4 w-4 rounded border-border bg-bg-tertiary text-accent-cyan focus:ring-accent-cyan/50 focus:ring-2 accent-accent-cyan"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <Badge variant="info">{KIND_LABEL[rec.kind]}</Badge>
                        <span className="text-sm font-semibold text-text-primary">{rec.title}</span>
                      </div>
                      {rec.description && (
                        <p className="text-xs text-text-secondary leading-relaxed">{rec.description}</p>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
