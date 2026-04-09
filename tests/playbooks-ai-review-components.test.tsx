/**
 * React render tests for the Phase 4.4 AiReviewPanel.
 * Mocks the OsDefinitionService so we never hit the real backend.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Mock the service module BEFORE importing the panel.
vi.mock('@/services/OsDefinitionService', async () => {
  const actual = await vi.importActual<any>('@/services/OsDefinitionService')
  return {
    ...actual,
    reviewDefinition: vi.fn(),
    createAiDraft: vi.fn(),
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
import type { OsDefinitionDetail, AiReviewResult } from '@/services/OsDefinitionService'

const reviewMock = svc.reviewDefinition as unknown as ReturnType<typeof vi.fn>
const draftMock = svc.createAiDraft as unknown as ReturnType<typeof vi.fn>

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
    usage: { prompt_tokens: 100, completion_tokens: 50 },
    notice: null,
    ...overrides,
  }
}

function withProviders(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>
}

beforeEach(() => {
  reviewMock.mockReset()
  draftMock.mockReset()
})

// ─── trigger flow ──────────────────────────────────────────────────────────

describe('AiReviewPanel — trigger flow', () => {
  it('renders model picker, mode select, scope select, and Run button', () => {
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    expect(screen.getByTestId('mock-model-selector')).toBeInTheDocument()
    expect(screen.getByTestId('ai-review-run')).toBeInTheDocument()
  })

  it('calls reviewDefinition with model + mode + scope when Run is clicked', async () => {
    reviewMock.mockResolvedValue(makeReviewResult())
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(reviewMock).toHaveBeenCalled())
    const arg = reviewMock.mock.calls[0]
    expect(arg[0]).toBe('def-1')
    expect(arg[1]).toMatchObject({ mode: 'default', scope: 'recent' })
  })

  it('shows the LLM source badge when result.source = "llm"', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ model: 'claude-sonnet-4-6' }))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByText('claude-sonnet-4-6')).toBeInTheDocument())
  })

  it('shows the stub badge when result.source = "stub"', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({
      source: 'stub',
      notice: 'AI review unavailable: gateway not configured',
    }))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByText('stub')).toBeInTheDocument())
  })

  it('renders the empty "no suggestions" state when LLM returns []', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ recommendations: [] }))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByText('No suggestions')).toBeInTheDocument())
  })

  it('surfaces a review error inline', async () => {
    reviewMock.mockRejectedValue(new Error('boom'))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByTestId('ai-review-error')).toHaveTextContent('boom'))
  })
})

// ─── recommendation list ───────────────────────────────────────────────────

describe('AiReviewPanel — recommendations', () => {
  const recs = [
    { id: 'r1', kind: 'edit_content', title: 'Tighten intro', description: 'first line is vague', target: 'line 1' },
    { id: 'r2', kind: 'add_section',  title: 'Add success criteria', description: 'define done', target: 'end' },
  ] as any

  it('renders one row per recommendation', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ recommendations: recs }))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByTestId('ai-review-rec-r1')).toBeInTheDocument())
    expect(screen.getByText('Tighten intro')).toBeInTheDocument()
    expect(screen.getByText('Add success criteria')).toBeInTheDocument()
  })

  it('starts with all recommendations accepted by default', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ recommendations: recs }))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByText('2 of 2 accepted')).toBeInTheDocument())
  })

  it('toggles accepted when a checkbox is clicked', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ recommendations: recs }))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByTestId('ai-review-rec-r1-checkbox')).toBeInTheDocument())
    const cb = screen.getByTestId('ai-review-rec-r1-checkbox')
    fireEvent.click(cb)
    await waitFor(() => expect(screen.getByText('1 of 2 accepted')).toBeInTheDocument())
  })

  it('Clear empties the accepted set and disables Apply', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ recommendations: recs }))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByText('Clear')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Clear'))
    await waitFor(() => expect(screen.getByText('0 of 2 accepted')).toBeInTheDocument())
    const apply = screen.getByTestId('ai-review-apply') as HTMLButtonElement
    expect(apply.disabled).toBe(true)
  })
})

// ─── apply flow ────────────────────────────────────────────────────────────

describe('AiReviewPanel — apply flow', () => {
  const recs = [
    { id: 'r1', kind: 'note', title: 'fix typo', description: 'small fix', target: null },
  ] as any

  it('Apply calls createAiDraft with the accepted ids and closes the panel', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ recommendations: recs }))
    draftMock.mockResolvedValue({ version: { id: 'v2', published_at: null } })
    const onClose = vi.fn()
    const onDraftCreated = vi.fn()
    render(withProviders(
      <AiReviewPanel detail={makeDetail()} onClose={onClose} onDraftCreated={onDraftCreated} />
    ))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByTestId('ai-review-apply')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('ai-review-apply'))
    await waitFor(() => expect(draftMock).toHaveBeenCalled())
    const arg = draftMock.mock.calls[0]
    expect(arg[0]).toBe('def-1')
    expect(arg[1].applied_recommendation_ids).toEqual(['r1'])
    expect(arg[1].content_body).toBe('# original')
    await waitFor(() => expect(onDraftCreated).toHaveBeenCalledWith('v2'))
    expect(onClose).toHaveBeenCalled()
  })

  it('surfaces a draft creation error inline', async () => {
    reviewMock.mockResolvedValue(makeReviewResult({ recommendations: recs }))
    draftMock.mockRejectedValue(new Error('draft failed'))
    render(withProviders(<AiReviewPanel detail={makeDetail()} onClose={() => {}} />))
    fireEvent.click(screen.getByTestId('ai-review-run'))
    await waitFor(() => expect(screen.getByTestId('ai-review-apply')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('ai-review-apply'))
    await waitFor(() => expect(screen.getByTestId('ai-draft-error')).toHaveTextContent('draft failed'))
  })
})
