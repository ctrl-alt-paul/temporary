/**
 * Render-level tests for the small reusable Playbooks components.
 */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DefinitionCard } from '../src/features/playbooks/components/DefinitionCard'
import { BindingRow } from '../src/features/playbooks/components/BindingRow'
import type { OsDefinitionSummary, OsBinding } from '../src/services/OsDefinitionService'

function makeDefinition(overrides: Partial<OsDefinitionSummary> = {}): OsDefinitionSummary {
  return {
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
  }
}

function makeBinding(overrides: Partial<OsBinding> = {}): OsBinding {
  return {
    id: 'b-1',
    definition_id: 'def-1',
    binding_type: 'task_execution',
    department_id: null,
    stage: null,
    task_type: null,
    runtime_type: null,
    engine_type: null,
    project_id: null,
    priority: 0,
    active: true,
    ...overrides,
  }
}

function withRouter(node: React.ReactNode) {
  return <MemoryRouter>{node}</MemoryRouter>
}

// ─── DefinitionCard ────────────────────────────────────────────────────────

describe('DefinitionCard', () => {
  it('renders title, key, domain, and status', () => {
    render(withRouter(<DefinitionCard definition={makeDefinition()} />))
    expect(screen.getByText('Engineering — Feature')).toBeInTheDocument()
    expect(screen.getByText('engineering/feature')).toBeInTheDocument()
    expect(screen.getByText('engineering')).toBeInTheDocument()
    expect(screen.getByText('published')).toBeInTheDocument()
  })

  it('links to the detail page for this definition', () => {
    render(withRouter(<DefinitionCard definition={makeDefinition({ id: 'abc-123' })} />))
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('/playbooks/abc-123')
  })

  it('renders the type label for every definition type', () => {
    const types = ['playbook', 'prompt', 'validation', 'parser_contract', 'governance'] as const
    const labels = ['Playbook', 'Prompt', 'Validation', 'Parser contract', 'Governance']
    for (let i = 0; i < types.length; i++) {
      const { unmount } = render(withRouter(
        <DefinitionCard definition={makeDefinition({ type: types[i], id: `id-${i}` })} />
      ))
      expect(screen.getByText(labels[i])).toBeInTheDocument()
      unmount()
    }
  })
})

// ─── BindingRow ─────────────────────────────────────────────────────────────

describe('BindingRow', () => {
  it('renders binding_type pill and "global" label when no scope dimensions are set', () => {
    render(<BindingRow binding={makeBinding()} />)
    expect(screen.getByText('task_execution')).toBeInTheDocument()
    expect(screen.getByText(/global/i)).toBeInTheDocument()
  })

  it('renders each non-null scope dimension as a pill', () => {
    render(<BindingRow binding={makeBinding({
      department_id: 'engineering',
      stage: 'build',
      task_type: 'feature',
      runtime_type: 'static',
    })} />)
    // Match each value (label + value text are concatenated in one span)
    const row = screen.getByTestId('binding-row')
    expect(row).toHaveTextContent(/department:\s*engineering/)
    expect(row).toHaveTextContent(/stage:\s*build/)
    expect(row).toHaveTextContent(/task type:\s*feature/)
    expect(row).toHaveTextContent(/runtime:\s*static/)
  })

  it('shows the inactive pill when binding.active is false', () => {
    render(<BindingRow binding={makeBinding({ active: false })} />)
    expect(screen.getByText('inactive')).toBeInTheDocument()
  })

  it('renders the priority value', () => {
    render(<BindingRow binding={makeBinding({ priority: 42 })} />)
    expect(screen.getByText(/priority 42/)).toBeInTheDocument()
  })
})
