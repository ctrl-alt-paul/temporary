/**
 * Render-level tests for WorkflowAiReviewPanel — CLI agent stepper flow.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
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
    startCliReview: vi.fn(),
    startCliApply: vi.fn(),
    startCliVerify: vi.fn(),
    listWorkflowReviews: vi.fn(),
    getWorkflowReview: vi.fn(),
    approveChanges: vi.fn(),
  }
})

vi.mock('@/services/ProjectService', async () => {
  const actual = await vi.importActual<any>('@/services/ProjectService')
  return { ...actual, getEngineModels: vi.fn().mockResolvedValue({}) }
})

import { WorkflowAiReviewPanel } from '../src/features/workflows/components/WorkflowAiReviewPanel'
import * as svc from '@/services/OsWorkflowService'
import type { OsWorkflowDetail } from '@/services/OsWorkflowService'

const listMock = svc.listWorkflowReviews as unknown as ReturnType<typeof vi.fn>
const startMock = svc.startCliReview as unknown as ReturnType<typeof vi.fn>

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

function withProviders(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>
}

beforeEach(() => {
  listMock.mockReset()
  startMock.mockReset()
  listMock.mockResolvedValue({ workflow_id: 'engineering-feature', reviews: [] })
})

describe('WorkflowAiReviewPanel', () => {
  it('shows history when no active review', async () => {
    render(withProviders(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    await waitFor(() => expect(screen.getByText(/No reviews yet/)).toBeInTheDocument())
  })

  it('shows engine selector and Run Review button', async () => {
    render(withProviders(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    await waitFor(() => expect(screen.getByTestId('workflow-ai-review-run')).toBeInTheDocument())
    expect(screen.getByText('Claude Code')).toBeInTheDocument()
  })

  it('dispatches a CLI review when Run Review is clicked', async () => {
    startMock.mockResolvedValue({ status: 'started', review_id: 'rev-1' })
    render(withProviders(<WorkflowAiReviewPanel workflow={makeWorkflow()} />))
    await waitFor(() => screen.getByTestId('workflow-ai-review-run'))
    fireEvent.click(screen.getByTestId('workflow-ai-review-run'))
    expect(startMock).toHaveBeenCalledWith('engineering-feature', expect.objectContaining({ engine: 'claude-code' }))
  })
})
