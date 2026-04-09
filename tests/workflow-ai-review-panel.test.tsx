/**
 * Render-level tests for WorkflowAiReviewPanel — Phase 4 hardening Piece B5.
 * Mocks the streaming helper so the test drives the lifecycle directly.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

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
  return { ...actual, streamWorkflowReview: vi.fn() }
})

vi.mock('@/components/ui/ModelSelector', () => ({
  ModelSelector: ({ value, onChange }: any) => (
    <input
      data-testid="mock-model-selector"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
    />
  ),
}))

import { WorkflowAiReviewPanel } from '../src/features/workflows/components/WorkflowAiReviewPanel'
import * as svc from '@/services/OsWorkflowService'
import type {
  OsWorkflowDetail,
  WorkflowAiReviewResult,
  WorkflowAiRecommendation,
} from '@/services/OsWorkflowService'
import type { StreamHandlers } from '@/services/OsDefinitionService'

const streamMock = svc.streamWorkflowReview as unknown as ReturnType<typeof vi.fn>

function captureHandlers() {
  let captured: StreamHandlers<WorkflowAiReviewResult> | null = null
  streamMock.mockImplementation((_id: string, _input: unknown, handlers: StreamHandlers<WorkflowAiReviewResult>) => {
    captured = handlers
    return new AbortController()
  })
  return () => captured
}

function makeWorkflow(overrides: Partial<OsWorkflowDetail> = {}): OsWorkflowDetail {
  return {
    id: 'engineering-feature',
    category: 'task',
    title: 'Engineering · Feature tasks',
    emoji: '⚙️',
    description: 'desc',
    department: 'engineering',
    task_type: 'feature',
    member_count: 2,
    missing_count: 0,
    member_types: { playbook: 1, prompt: 1 },
    members: [
      { definition_id: 'def-feature', key: 'engineering/feature', title: 'Feature playbook', type: 'playbook', domain: 'engineering', status: 'published', role: 'primary', missing: false },
      { definition_id: 'def-prompt',  key: 'task-prompt/engineering', title: 'Eng task prompt', type: 'prompt', domain: 'engineering', status: 'published', role: 'task_prompt', missing: false },
    ],
    ...overrides,
  }
}

function makeRec(overrides: Partial<WorkflowAiRecommendation> = {}): WorkflowAiRecommendation {
  return {
    id: 'r1',
    kind: 'note',
    title: 'Suggestion',
    description: 'Try this',
    target: null,
    target_definition_id: null,
    target_definition_key: null,
    ...overrides,
  }
}

function makeResult(recs: WorkflowAiRecommendation[]): WorkflowAiReviewResult {
  return {
    workflow_id: 'engineering-feature',
    workflow_title: 'Engineering · Feature tasks',
    model: 'claude-sonnet-4-6',
    mode: 'default',
    source: 'llm',
    generated_at: '2026-04-09T10:00:00Z',
    recommendations: recs,
    raw_text: null,
    usage: null,
    notice: null,
    evidence_summary: null,
  }
}

function withRouter(node: React.ReactNode) {
  return <MemoryRouter>{node}</MemoryRouter>
}

beforeEach(() => {
  streamMock.mockReset()
})

describe('WorkflowAiReviewPanel', () => {
  it('runs a review and groups recommendations by member', async () => {
    const get = captureHandlers()
    render(withRouter(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))

    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    expect(streamMock).toHaveBeenCalledTimes(1)
    expect(streamMock.mock.calls[0][0]).toBe('engineering-feature')

    act(() => {
      get()!.onChunk('hello')
      get()!.onDone(makeResult([
        makeRec({ id: 'r1', title: 'Tighten intro', target_definition_id: 'def-feature' }),
        makeRec({ id: 'r2', title: 'Drop redundant prompt line', target_definition_id: 'def-prompt' }),
        makeRec({ id: 'r3', title: 'Another for the playbook', target_definition_id: 'def-feature' }),
      ]))
    })

    await waitFor(() => expect(screen.getByTestId('workflow-ai-review-grouped')).toBeInTheDocument())
    expect(screen.getByTestId('workflow-rec-group-def-feature')).toBeInTheDocument()
    expect(screen.getByTestId('workflow-rec-group-def-prompt')).toBeInTheDocument()
    expect(screen.getByText('Feature playbook')).toBeInTheDocument()
    expect(screen.getByText('Eng task prompt')).toBeInTheDocument()
    expect(screen.getByText('Tighten intro')).toBeInTheDocument()
    expect(screen.getByText('Another for the playbook')).toBeInTheDocument()
  })

  it('falls back to target_definition_key when only the key is provided', async () => {
    const get = captureHandlers()
    render(withRouter(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    act(() => {
      get()!.onDone(makeResult([
        makeRec({ id: 'r1', target_definition_id: null, target_definition_key: 'engineering/feature' }),
      ]))
    })
    await waitFor(() => expect(screen.getByText('Feature playbook')).toBeInTheDocument())
  })

  it('groups orphan recommendations under "Unattributed"', async () => {
    const get = captureHandlers()
    render(withRouter(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    act(() => {
      get()!.onDone(makeResult([
        makeRec({ id: 'r1', title: 'Loose suggestion' }),
      ]))
    })
    await waitFor(() => expect(screen.getByText('Unattributed')).toBeInTheDocument())
    expect(screen.getByText('Loose suggestion')).toBeInTheDocument()
  })

  it('shows the streaming progress counter while chunks arrive', async () => {
    const get = captureHandlers()
    render(withRouter(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    act(() => { get()!.onChunk('1234567890') })
    expect(screen.getByText(/Reviewing… \(10 chars\)/)).toBeInTheDocument()
  })

  it('surfaces stream errors', async () => {
    const get = captureHandlers()
    render(withRouter(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    act(() => { get()!.onError('boom') })
    await waitFor(() => expect(screen.getByTestId('workflow-ai-review-error')).toHaveTextContent('boom'))
  })

  it('renders the no-suggestions empty state when the model returns nothing', async () => {
    const get = captureHandlers()
    render(withRouter(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    act(() => { get()!.onDone(makeResult([])) })
    await waitFor(() => expect(screen.getByText(/No suggestions/)).toBeInTheDocument())
  })

  it('toggles accept checkboxes', async () => {
    const get = captureHandlers()
    render(withRouter(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    act(() => {
      get()!.onDone(makeResult([
        makeRec({ id: 'r1', target_definition_id: 'def-feature' }),
      ]))
    })
    await waitFor(() => expect(screen.getByTestId('workflow-rec-r1')).toBeInTheDocument())
    const checkbox = screen.getByLabelText('Accept Suggestion') as HTMLInputElement
    expect(checkbox.checked).toBe(true) // accepted-by-default
    fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(false)
  })
})
