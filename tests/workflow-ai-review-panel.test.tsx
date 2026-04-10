/**
 * Render-level tests for WorkflowAiReviewPanel — collapsible stage flow.
 * Mocks streaming + history services.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as any
}

vi.mock('@/services/OsWorkflowService', async () => {
  const actual = await vi.importActual<any>('@/services/OsWorkflowService')
  return {
    ...actual,
    streamWorkflowReview: vi.fn(),
    listWorkflowReviews: vi.fn(),
    getWorkflowReview: vi.fn(),
    generateChanges: vi.fn(),
    approveChanges: vi.fn(),
    verifyReview: vi.fn(),
    verifyChanges: vi.fn(),
    saveVerdicts: vi.fn(),
  }
})

vi.mock('@/components/ui/ModelSelector', () => ({
  ModelSelector: ({ value, onChange }: any) => (
    <input data-testid="mock-model-selector" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />
  ),
}))

import { WorkflowAiReviewPanel } from '../src/features/workflows/components/WorkflowAiReviewPanel'
import * as svc from '@/services/OsWorkflowService'
import type { OsWorkflowDetail, WorkflowAiReviewResult } from '@/services/OsWorkflowService'
import type { StreamHandlers } from '@/services/OsDefinitionService'

const streamMock = svc.streamWorkflowReview as unknown as ReturnType<typeof vi.fn>
const listMock = svc.listWorkflowReviews as unknown as ReturnType<typeof vi.fn>

function captureHandlers() {
  let captured: StreamHandlers<WorkflowAiReviewResult> | null = null
  streamMock.mockImplementation((_id: string, _input: unknown, handlers: StreamHandlers<WorkflowAiReviewResult>) => {
    captured = handlers
    return new AbortController()
  })
  return () => captured
}

function makeWorkflow(): OsWorkflowDetail {
  return {
    id: 'engineering-feature', category: 'task', title: 'Engineering · Feature tasks',
    emoji: '⚙️', description: 'desc', department: 'engineering', task_type: 'feature',
    member_count: 2, missing_count: 0, member_types: { playbook: 1, prompt: 1 },
    members: [
      { definition_id: 'def-feature', key: 'engineering/feature', title: 'Feature playbook', type: 'playbook', domain: 'engineering', status: 'published', role: 'primary', missing: false },
      { definition_id: 'def-prompt', key: 'task-prompt/engineering', title: 'Eng task prompt', type: 'prompt', domain: 'engineering', status: 'published', role: 'task_prompt', missing: false },
    ],
  }
}

function makeResult(recs: any[] = []): WorkflowAiReviewResult {
  return {
    workflow_id: 'engineering-feature', workflow_title: 'Engineering · Feature tasks',
    model: 'test-model', mode: 'default', source: 'llm',
    generated_at: '2026-04-10T10:00:00Z', recommendations: recs,
    raw_text: null, usage: null, notice: null, evidence_summary: null,
    report_markdown: '# Report\n\nNo issues found.', review_id: 'rev-1',
  }
}

function withProviders(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>
}

beforeEach(() => {
  streamMock.mockReset()
  listMock.mockReset()
  listMock.mockResolvedValue({ workflow_id: 'engineering-feature', reviews: [] })
})

describe('WorkflowAiReviewPanel', () => {
  it('shows history when no active review', async () => {
    render(withProviders(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    await waitFor(() => expect(screen.getByText(/No reviews yet/)).toBeInTheDocument())
  })

  it('runs a review and shows the stage flow', async () => {
    const get = captureHandlers()
    render(withProviders(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))

    // Stage 1 streaming
    await waitFor(() => expect(screen.getByText(/Reviewing Engineering/)).toBeInTheDocument())

    act(() => { get()!.onChunk('hello') })
    act(() => {
      get()!.onDone(makeResult([
        { id: 'r1', kind: 'note', title: 'Fix A', description: 'desc', target: null, target_definition_id: 'def-feature', target_definition_key: 'engineering/feature' },
      ]))
    })

    // Stage titles visible
    await waitFor(() => expect(screen.getByText('Fix A')).toBeInTheDocument())
    expect(screen.getByText('Review Summary')).toBeInTheDocument()
    expect(screen.getByText('Recommendations')).toBeInTheDocument()
  })

  it('surfaces stream errors', async () => {
    const get = captureHandlers()
    render(withProviders(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    act(() => { get()!.onError('boom') })
    await waitFor(() => expect(screen.getByText('boom')).toBeInTheDocument())
  })
})
