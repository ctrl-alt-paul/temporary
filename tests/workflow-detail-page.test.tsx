/**
 * Render-level tests for WorkflowDetailPage + WorkflowMemberRow
 * (Phase 4 hardening Piece B4).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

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
  return { ...actual, getWorkflowDetail: vi.fn() }
})

vi.mock('@/services/OsDefinitionService', async () => {
  const actual = await vi.importActual<any>('@/services/OsDefinitionService')
  return { ...actual, getDefinitionDetail: vi.fn() }
})

import WorkflowDetailPage from '../src/features/workflows/WorkflowDetailPage'
import * as wsvc from '@/services/OsWorkflowService'
import * as dsvc from '@/services/OsDefinitionService'
import type { OsWorkflowDetail } from '@/services/OsWorkflowService'

const detailMock = wsvc.getWorkflowDetail as unknown as ReturnType<typeof vi.fn>
const defMock = dsvc.getDefinitionDetail as unknown as ReturnType<typeof vi.fn>

function makeWorkflow(overrides: Partial<OsWorkflowDetail> = {}): OsWorkflowDetail {
  return {
    id: 'engineering-feature',
    category: 'task',
    title: 'Engineering · Feature tasks',
    emoji: '⚙️',
    description: 'How an engineering feature task runs end to end',
    department: 'engineering',
    task_type: 'feature',
    member_count: 4,
    missing_count: 1,
    member_types: { playbook: 2, prompt: 1, validation: 1 },
    members: [
      {
        definition_id: 'def-feature', key: 'engineering/feature', title: 'Feature playbook',
        type: 'playbook', domain: 'engineering', status: 'published',
        role: 'primary', missing: false,
      },
      {
        definition_id: 'def-common', key: 'engineering/common', title: 'Engineering common',
        type: 'playbook', domain: 'engineering', status: 'published',
        role: 'shared_common', missing: false,
      },
      {
        definition_id: 'def-prompt', key: 'task-prompt/engineering', title: 'Engineering task prompt',
        type: 'prompt', domain: 'engineering', status: 'published',
        role: 'task_prompt', missing: false,
      },
      {
        key: 'validation/missing-thing', role: 'cross_cutting_validation', missing: true,
      },
    ],
    ...overrides,
  }
}

function withProviders(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/workflows/engineering-feature']}>
        <Routes>
          <Route path="/workflows/:id" element={node} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  detailMock.mockReset()
  defMock.mockReset()
})

describe('WorkflowDetailPage', () => {
  it('renders the header with title, description, category, department, task type', async () => {
    detailMock.mockResolvedValue({ workflow: makeWorkflow() })
    render(withProviders(<WorkflowDetailPage />))
    await waitFor(() => expect(screen.getByText('Engineering · Feature tasks')).toBeInTheDocument())
    expect(screen.getByText(/end to end/)).toBeInTheDocument()
    expect(screen.getByText('task')).toBeInTheDocument()
    expect(screen.getByText('engineering')).toBeInTheDocument()
    expect(screen.getByText('feature')).toBeInTheDocument()
    expect(screen.getByText('1 missing')).toBeInTheDocument()
  })

  it('shows members in execution flow steps', async () => {
    detailMock.mockResolvedValue({ workflow: makeWorkflow() })
    render(withProviders(<WorkflowDetailPage />))
    await waitFor(() => expect(screen.getByTestId('workflow-flow-1')).toBeInTheDocument())
    expect(screen.getByTestId('workflow-flow-2')).toBeInTheDocument()
    expect(screen.getByTestId('workflow-flow-3')).toBeInTheDocument()
    expect(screen.getByTestId('workflow-flow-6')).toBeInTheDocument()
  })

  it('expands a member row and fetches its content on click', async () => {
    detailMock.mockResolvedValue({ workflow: makeWorkflow() })
    defMock.mockResolvedValue({
      definition: { id: 'def-feature', type: 'playbook', key: 'engineering/feature', title: 'x', domain: 'engineering', status: 'published', current_version_id: 'v1', created_at: '', updated_at: '' },
      current_version: {
        id: 'v1', definition_id: 'def-feature', version_number: 1, content_format: 'markdown',
        content_body: '# Engineering Feature Playbook\n\nDo the thing.',
        metadata: null, change_summary: null, created_by: null, created_at: '', published_at: '',
      },
      usage: { binding_count: 1 },
    })

    render(withProviders(<WorkflowDetailPage />))
    await waitFor(() => expect(screen.getByText('Feature playbook')).toBeInTheDocument())

    const row = screen.getByTestId('workflow-member-engineering/feature')
    const expandTrigger = row.querySelector('[role="button"]') ?? row
    fireEvent.click(expandTrigger)

    await waitFor(() =>
      expect(screen.getByText(/Engineering Feature Playbook/)).toBeInTheDocument(),
    )
    expect(defMock).toHaveBeenCalledWith('def-feature')
  })

  it('renders missing members as non-expandable with a warning', async () => {
    detailMock.mockResolvedValue({ workflow: makeWorkflow() })
    render(withProviders(<WorkflowDetailPage />))
    await waitFor(() => expect(screen.getByText('not seeded')).toBeInTheDocument())
    // Missing rows should not have triggered any definition fetch when clicked.
    const missing = screen.getByTestId('workflow-member-validation/missing-thing')
    const missingTrigger = missing.querySelector('[role="button"]') ?? missing
    fireEvent.click(missingTrigger)
    expect(defMock).not.toHaveBeenCalled()
  })

  it('shows an error card when the workflow detail fetch fails', async () => {
    detailMock.mockRejectedValue(new Error('nope'))
    render(withProviders(<WorkflowDetailPage />))
    await waitFor(() => expect(screen.getByText(/nope/)).toBeInTheDocument())
  })
})
