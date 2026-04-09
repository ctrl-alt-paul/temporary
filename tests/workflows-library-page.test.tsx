/**
 * Render-level tests for WorkflowsLibraryPage (Phase 4 hardening Piece B3).
 * Mocks the OsWorkflowService listWorkflows call so no network is required.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

// jsdom doesn't ship matchMedia — PageContainer's useMediaQuery needs it.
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
    listWorkflows: vi.fn(),
  }
})

import WorkflowsLibraryPage from '../src/features/workflows/WorkflowsLibraryPage'
import * as svc from '@/services/OsWorkflowService'
import type { OsWorkflowSummary } from '@/services/OsWorkflowService'

const listMock = svc.listWorkflows as unknown as ReturnType<typeof vi.fn>

function makeWorkflow(overrides: Partial<OsWorkflowSummary> = {}): OsWorkflowSummary {
  return {
    id: 'engineering-feature',
    category: 'task',
    title: 'Engineering · Feature tasks',
    emoji: '⚙️',
    description: 'How an engineering feature task runs end to end',
    department: 'engineering',
    task_type: 'feature',
    member_count: 11,
    missing_count: 0,
    member_types: { playbook: 4, prompt: 2, validation: 2, parser_contract: 3 },
    ...overrides,
  }
}

function withProviders(node: React.ReactNode, initialEntries: string[] = ['/workflows']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>{node}</MemoryRouter>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  listMock.mockReset()
})

describe('WorkflowsLibraryPage', () => {
  it('renders workflows grouped into category sections', async () => {
    listMock.mockResolvedValue({
      workflows: [
        makeWorkflow(),
        makeWorkflow({ id: 'product-feature', department: 'product', title: 'Product · Feature tasks' }),
        makeWorkflow({
          id: 'scheduler', category: 'operational', title: 'Scheduler',
          department: null, task_type: null, member_types: { governance: 2 },
        }),
        makeWorkflow({
          id: 'ai-review', category: 'meta', title: 'AI review',
          department: null, task_type: null, member_types: { prompt: 2 },
        }),
      ],
      counts: { task: 2, operational: 1, meta: 1 },
    })

    render(withProviders(<WorkflowsLibraryPage />))

    await waitFor(() => expect(screen.getByText('Engineering · Feature tasks')).toBeInTheDocument())
    expect(screen.getByText('Product · Feature tasks')).toBeInTheDocument()
    expect(screen.getByText('Scheduler')).toBeInTheDocument()
    expect(screen.getByText('AI review')).toBeInTheDocument()

    // category sections present
    expect(screen.getByTestId('workflow-section-task')).toBeInTheDocument()
    expect(screen.getByTestId('workflow-section-operational')).toBeInTheDocument()
    expect(screen.getByTestId('workflow-section-meta')).toBeInTheDocument()
  })

  it('filters by category when a pill is clicked', async () => {
    listMock.mockResolvedValue({
      workflows: [
        makeWorkflow(),
        makeWorkflow({ id: 'scheduler', category: 'operational', title: 'Scheduler', department: null }),
      ],
      counts: { task: 1, operational: 1, meta: 0 },
    })

    render(withProviders(<WorkflowsLibraryPage />))
    await waitFor(() => expect(screen.getByText('Engineering · Feature tasks')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('workflow-stat-operational'))

    await waitFor(() => {
      expect(screen.queryByText('Engineering · Feature tasks')).not.toBeInTheDocument()
      expect(screen.getByText('Scheduler')).toBeInTheDocument()
    })
  })

  it('respects the category query param on first render', async () => {
    listMock.mockResolvedValue({
      workflows: [
        makeWorkflow(),
        makeWorkflow({ id: 'scheduler', category: 'operational', title: 'Scheduler', department: null }),
      ],
      counts: { task: 1, operational: 1, meta: 0 },
    })

    render(withProviders(<WorkflowsLibraryPage />, ['/workflows?category=operational']))

    await waitFor(() => expect(screen.getByText('Scheduler')).toBeInTheDocument())
    expect(screen.queryByText('Engineering · Feature tasks')).not.toBeInTheDocument()
  })

  it('shows the missing indicator when a workflow has unseeded members', async () => {
    listMock.mockResolvedValue({
      workflows: [makeWorkflow({ missing_count: 3 })],
      counts: { task: 1, operational: 0, meta: 0 },
    })

    render(withProviders(<WorkflowsLibraryPage />))
    // The polished card surfaces the missing count via a small chip with the
    // count and a tooltip — assert the chip is present alongside the card.
    await waitFor(() => expect(screen.getByTestId('workflow-card-engineering-feature')).toBeInTheDocument())
    expect(screen.getByTitle(/3 unseeded definitions/)).toBeInTheDocument()
  })

  it('shows an empty state when all workflows are filtered out', async () => {
    listMock.mockResolvedValue({
      workflows: [makeWorkflow()],
      counts: { task: 1, operational: 0, meta: 0 },
    })

    render(withProviders(<WorkflowsLibraryPage />, ['/workflows?category=meta']))
    await waitFor(() => expect(screen.getByText(/No workflows match/)).toBeInTheDocument())
  })

  it('renders an error card when the query fails', async () => {
    listMock.mockRejectedValue(new Error('boom'))

    render(withProviders(<WorkflowsLibraryPage />))
    await waitFor(() => expect(screen.getByText(/boom/)).toBeInTheDocument())
  })
})
