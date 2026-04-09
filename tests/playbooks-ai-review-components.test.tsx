/**
 * React render tests for the Phase 4.4 AiReviewPanel — streaming variant.
 * Mocks the OsDefinitionService streaming helpers so no network calls happen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Mock the service module BEFORE importing the panel.
vi.mock('@/services/OsDefinitionService', async () => {
  const actual = await vi.importActual<any>('@/services/OsDefinitionService')
  return {
    ...actual,
    streamAiReview: vi.fn(),
    streamAiApply: vi.fn(),
  }
})

// ModelSelector hits the gateway via react-query — mock it out so we don't
// need network for these tests.
vi.mock('@/components/ui/ModelSelector', () => ({
  ModelSelector: ({ value, onChange }: any) => (
    <input
      data-testid="mock-model-selector"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
    />
  ),
}))

import { AiReviewPanel } from '../src/features/playbooks/components/AiReviewPanel'
import * as svc from '@/services/OsDefinitionService'
import type {
  OsDefinitionDetail,
  AiReviewResult,
  AiApplyResult,
  StreamHandlers,
} from '@/services/OsDefinitionService'

const streamReviewMock = svc.streamAiReview as unknown as ReturnType<typeof vi.fn>
const streamApplyMock = svc.streamAiApply as unknown as ReturnType<typeof vi.fn>

/**
 * Test helper that exposes the captured handlers from a streamAi*
 * mock so the test can drive the stream lifecycle by hand.
 */
function captureStream<T>(mock: ReturnType<typeof vi.fn>) {
  let captured: StreamHandlers<T> | null = null
  mock.mockImplementation((_id: string, _input: unknown, handlers: StreamHandlers<T>) => {
    captured = handlers
    return new AbortController()
  })
  return () => captured
}

function makeDetail(overrides: Partial<OsDefinitionDetail['definition']> = {}): OsDefinitionDetail {
  return {
    definition: {
      id: 'def-1',
      type: 'playbook',
      key: 'engineering/feature',
      title: 'Engineering — Feature',
      domain: 'engineering',
      status: 'published',
      current_version_id: 'ver-1',
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
      ...overrides,
    },
    current_version: {
      id: 'ver-1',
      definition_id: 'def-1',
      version_number: 1,
      content_format: 'markdown',
      content_body: '# original',
      metadata: null,
      change_summary: null,
      created_by: null,
      created_at: '2026-04-01T00:00:00Z',
      published_at: '2026-04-01T00:01:00Z',
    },
    usage: { binding_count: 1 },
  }
}

function makeReviewResult(overrides: Partial<AiReviewResult> = {}): AiReviewResult {
  return {
    definition_id: 'def-1',
    definition_key: 'engineering/feature',
    model: 'claude-sonnet-4-6',
    mode: 'default',
    scope: 'recent',
    source: 'llm',
    generated_at: '2026-04-09T10:00:00Z',
    recommendations: [],
    raw_text: null,
    usage: { prompt_tokens: 100, completion_tokens: 50 },
    notice: null,
    evidence_summary: null,
    ...overrides,
  }
}

function withProviders(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>
}

beforeEach(() => {
  streamReviewMock.mockReset()
  streamApplyMock.mockReset()
})

// ─── trigger flow ──────────────────────────────────────────────────────────

describe('AiReviewPanel — trigger flow', () => {
  it('renders model picker, mode select, scope select, and Run button', () => {
    streamReviewMock.mockReturnValue(new AbortController())
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    expect(screen.getByTestId('mock-model-selector')).toBeInTheDocument()
    expect(screen.getByTestId('ai-review-run')).toBeInTheDocument()
  })

  it('calls streamAiReview with model + mode + scope when Run is clicked', () => {
    const getReviewHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    expect(streamReviewMock).toHaveBeenCalled()
    const arg = streamReviewMock.mock.calls[0]
    expect(arg[0]).toBe('def-1')
    expect(arg[1]).toMatchObject({ mode: 'default', scope: 'recent' })
    expect(getReviewHandlers()).not.toBeNull()
  })

  it('shows the live progress char count while streaming', () => {
    const getHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getHandlers()!.onChunk('hello world') })
    expect(screen.getByText(/Reviewing… \(11 chars\)/)).toBeInTheDocument()
  })

  it('disables the Run button while a review is streaming', () => {
    captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    const btn = screen.getByTestId('ai-review-run') as HTMLButtonElement
    expect(btn.disabled).toBe(true)
  })

  it('shows the LLM source badge when result.source = "llm"', () => {
    const getHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getHandlers()!.onDone(makeReviewResult({ model: 'claude-sonnet-4-6' })) })
    expect(screen.getByText('claude-sonnet-4-6')).toBeInTheDocument()
  })

  it('shows the stub badge when result.source = "stub"', () => {
    const getHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getHandlers()!.onDone(makeReviewResult({ source: 'stub' })) })
    expect(screen.getByText('stub')).toBeInTheDocument()
  })

  it('renders the empty "no suggestions" state when LLM returns []', () => {
    const getHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getHandlers()!.onDone(makeReviewResult({ recommendations: [] })) })
    expect(screen.getByText('No suggestions')).toBeInTheDocument()
  })

  it('renders raw_text panel when parser failed (raw_text present + no recs)', () => {
    const getHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => {
      getHandlers()!.onDone(makeReviewResult({
        recommendations: [],
        raw_text: 'the model said this without an envelope',
        notice: 'Model returned text but no parseable recommendations envelope. Raw response below.',
      }))
    })
    expect(screen.getByTestId('ai-review-raw-text')).toBeInTheDocument()
    expect(screen.getByText('the model said this without an envelope')).toBeInTheDocument()
  })

  it('surfaces a stream error inline', () => {
    const getHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getHandlers()!.onError('boom') })
    expect(screen.getByTestId('ai-review-error')).toHaveTextContent('boom')
  })
})

// ─── recommendation list ───────────────────────────────────────────────────

describe('AiReviewPanel — recommendations', () => {
  const recs = [
    { id: 'r1', kind: 'edit_content', title: 'Tighten intro', description: 'first line is vague', target: 'line 1' },
    { id: 'r2', kind: 'add_section',  title: 'Add success criteria', description: 'define done', target: 'end' },
  ] as any

  function setupWithRecs() {
    const getHandlers = captureStream<AiReviewResult>(streamReviewMock)
    streamApplyMock.mockReturnValue(new AbortController())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getHandlers()!.onDone(makeReviewResult({ recommendations: recs })) })
  }

  it('renders one row per recommendation', () => {
    setupWithRecs()
    expect(screen.getByTestId('ai-review-rec-r1')).toBeInTheDocument()
    expect(screen.getByText('Tighten intro')).toBeInTheDocument()
    expect(screen.getByText('Add success criteria')).toBeInTheDocument()
  })

  it('starts with all recommendations accepted by default', () => {
    setupWithRecs()
    expect(screen.getByText('2 of 2 accepted')).toBeInTheDocument()
  })

  it('toggles accepted when a checkbox is clicked', () => {
    setupWithRecs()
    fireEvent.click(screen.getByTestId('ai-review-rec-r1-checkbox'))
    expect(screen.getByText('1 of 2 accepted')).toBeInTheDocument()
  })

  it('Clear empties the accepted set and disables Apply', () => {
    setupWithRecs()
    fireEvent.click(screen.getByText('Clear'))
    expect(screen.getByText('0 of 2 accepted')).toBeInTheDocument()
    const apply = screen.getByTestId('ai-review-apply') as HTMLButtonElement
    expect(apply.disabled).toBe(true)
  })
})

// ─── apply flow ────────────────────────────────────────────────────────────

describe('AiReviewPanel — apply flow', () => {
  const recs = [
    { id: 'r1', kind: 'note', title: 'fix typo', description: 'small fix', target: null },
  ] as any

  function setupForApply() {
    const getReviewHandlers = captureStream<AiReviewResult>(streamReviewMock)
    const getApplyHandlers = captureStream<AiApplyResult>(streamApplyMock)
    render(withProviders(
      <AiReviewPanel detail={makeDetail()} onClose={vi.fn()} onDraftCreated={vi.fn()} />
    ))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getReviewHandlers()!.onDone(makeReviewResult({ recommendations: recs })) })
    return { getReviewHandlers, getApplyHandlers }
  }

  it('Apply calls streamAiApply with the accepted recommendations', () => {
    const { getApplyHandlers } = setupForApply()
    fireEvent.click(screen.getByTestId('ai-review-apply'))
    expect(streamApplyMock).toHaveBeenCalled()
    const arg = streamApplyMock.mock.calls[0]
    expect(arg[0]).toBe('def-1')
    expect(arg[1].recommendations).toHaveLength(1)
    expect(arg[1].recommendations[0].id).toBe('r1')
    expect(getApplyHandlers()).not.toBeNull()
  })

  it('shows the streaming preview pane while apply is in progress', () => {
    const { getApplyHandlers } = setupForApply()
    fireEvent.click(screen.getByTestId('ai-review-apply'))
    act(() => {
      getApplyHandlers()!.onChunk('# new heading')
      getApplyHandlers()!.onChunk('\n\nedited body')
    })
    expect(screen.getByTestId('ai-review-apply-preview')).toBeInTheDocument()
    expect(screen.getByText(/# new heading[\s\S]*edited body/)).toBeInTheDocument()
    expect(screen.getByText(/Applying… \(\d+ chars\)/)).toBeInTheDocument()
  })

  it('calls onDraftCreated and onClose after apply completes', () => {
    const onClose = vi.fn()
    const onDraftCreated = vi.fn()
    streamReviewMock.mockReset()
    streamApplyMock.mockReset()
    const getReviewHandlers = captureStream<AiReviewResult>(streamReviewMock)
    const getApplyHandlers = captureStream<AiApplyResult>(streamApplyMock)
    render(withProviders(
      <AiReviewPanel detail={makeDetail()} onClose={onClose} onDraftCreated={onDraftCreated} />
    ))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    act(() => { getReviewHandlers()!.onDone(makeReviewResult({ recommendations: recs })) })
    fireEvent.click(screen.getByTestId('ai-review-apply'))
    act(() => {
      getApplyHandlers()!.onChunk('# edited')
      getApplyHandlers()!.onDone({
        version: { id: 'v2', published_at: null } as any,
        applied_count: 1,
        usage: null,
      })
    })
    expect(onDraftCreated).toHaveBeenCalledWith('v2')
    expect(onClose).toHaveBeenCalled()
  })

  it('surfaces an apply stream error inline', () => {
    const { getApplyHandlers } = setupForApply()
    fireEvent.click(screen.getByTestId('ai-review-apply'))
    act(() => { getApplyHandlers()!.onError('apply failed: gateway 503') })
    expect(screen.getByTestId('ai-apply-error')).toHaveTextContent('apply failed: gateway 503')
  })
})
