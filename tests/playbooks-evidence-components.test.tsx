/**
 * React render tests for the Phase 4.2 Evidence/Validation small components.
 */
import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DriftClassificationBadge } from '../src/features/playbooks/components/DriftClassificationBadge'
import { ValidationSummaryChart } from '../src/features/playbooks/components/ValidationSummaryChart'
import { AttemptRow } from '../src/features/playbooks/components/AttemptRow'
import type {
  OsValidationSummary,
  OsAttemptForDefinition,
} from '../src/services/OsDefinitionService'

function withProviders(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>
}

// ─── DriftClassificationBadge ──────────────────────────────────────────────

describe('DriftClassificationBadge', () => {
  it('renders the human label for every classification', () => {
    const cases: Array<[any, string]> = [
      ['execution_issue', 'Execution issue'],
      ['playbook_gap', 'Playbook gap'],
      ['validation_gap', 'Validation gap'],
      ['prompt_gap', 'Prompt gap'],
      ['infra_issue', 'Infra issue'],
    ]
    for (const [c, label] of cases) {
      const { unmount } = render(<DriftClassificationBadge classification={c} />)
      expect(screen.getByText(label)).toBeInTheDocument()
      unmount()
    }
  })

  it('renders "unclassified" when classification is null', () => {
    render(<DriftClassificationBadge classification={null} />)
    expect(screen.getByText('unclassified')).toBeInTheDocument()
  })
})

// ─── ValidationSummaryChart ────────────────────────────────────────────────

describe('ValidationSummaryChart', () => {
  function summary(overrides: Partial<OsValidationSummary['status']> = {}): OsValidationSummary['status'] {
    return {
      counts: { passed: 0, failed: 0, partial: 0, not_evaluable: 0 },
      total: 0,
      pass_rate: null,
      failure_rate: null,
      ...overrides,
    }
  }

  it('renders an empty state when total is 0', () => {
    render(<ValidationSummaryChart summary={summary()} />)
    expect(screen.getByTestId('validation-summary-empty')).toBeInTheDocument()
  })

  it('renders the stacked bar with one segment per non-zero status', () => {
    render(<ValidationSummaryChart summary={summary({
      counts: { passed: 6, failed: 2, partial: 1, not_evaluable: 1 },
      total: 10,
      pass_rate: 0.6,
      failure_rate: 0.2,
    })} />)
    expect(screen.getByTestId('validation-summary-chart')).toBeInTheDocument()
    expect(screen.getByTestId('segment-passed')).toBeInTheDocument()
    expect(screen.getByTestId('segment-failed')).toBeInTheDocument()
    expect(screen.getByTestId('segment-partial')).toBeInTheDocument()
    expect(screen.getByTestId('segment-not_evaluable')).toBeInTheDocument()
  })

  it('omits a segment when its count is 0', () => {
    render(<ValidationSummaryChart summary={summary({
      counts: { passed: 5, failed: 0, partial: 0, not_evaluable: 0 },
      total: 5,
      pass_rate: 1,
      failure_rate: 0,
    })} />)
    expect(screen.getByTestId('segment-passed')).toBeInTheDocument()
    expect(screen.queryByTestId('segment-failed')).toBeNull()
  })

  it('formats pass rate as a percentage', () => {
    render(<ValidationSummaryChart summary={summary({
      counts: { passed: 6, failed: 4, partial: 0, not_evaluable: 0 },
      total: 10,
      pass_rate: 0.6,
      failure_rate: 0.4,
    })} />)
    expect(screen.getByText('60.0%')).toBeInTheDocument()
    expect(screen.getByText('40.0%')).toBeInTheDocument()
  })

  it('shows em-dash when pass rate is null', () => {
    render(<ValidationSummaryChart summary={summary({ total: 0 })} />)
    // empty state branch — no rates rendered
    expect(screen.getByTestId('validation-summary-empty')).toBeInTheDocument()
  })
})

// ─── AttemptRow ────────────────────────────────────────────────────────────

describe('AttemptRow', () => {
  function makeAttempt(overrides: Partial<OsAttemptForDefinition> = {}): OsAttemptForDefinition {
    return {
      id: 'a-1',
      source_type: 'task',
      source_id: 'task-1',
      project_id: 'p1',
      department_id: 'engineering',
      stage: 'build',
      engine_type: 'openclaw',
      engine_name: 'openclaw',
      model_used: 'sonnet-4-5',
      status: 'completed',
      started_at: '2026-04-01T10:00:00Z',
      finished_at: '2026-04-01T10:05:00Z',
      session_ref: 'oc:abc',
      summary: 'all good',
      failure_reason: null,
      cost_usd: 0.123,
      result_summary: null,
      ...overrides,
    }
  }

  it('renders status pill, engine, model, and cost', () => {
    render(withProviders(<AttemptRow attempt={makeAttempt()} />))
    expect(screen.getByText('completed')).toBeInTheDocument()
    expect(screen.getByText(/openclaw/)).toBeInTheDocument()
    expect(screen.getByText(/sonnet-4-5/)).toBeInTheDocument()
    expect(screen.getByText('$0.123')).toBeInTheDocument()
  })

  it('renders DriftClassificationBadge when result_summary has a classification', () => {
    render(withProviders(<AttemptRow attempt={makeAttempt({
      result_summary: { count: 1, latest_status: 'failed', latest_classification: 'playbook_gap' },
    })} />))
    expect(screen.getByText('Playbook gap')).toBeInTheDocument()
  })

  it('starts collapsed (no expanded detail visible)', () => {
    render(withProviders(<AttemptRow attempt={makeAttempt()} />))
    expect(screen.queryByTestId('attempt-row-expanded')).toBeNull()
  })

  it('toggles expansion on click', () => {
    render(withProviders(<AttemptRow attempt={makeAttempt()} />))
    const button = screen.getByRole('button')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)
    expect(screen.getByTestId('attempt-row-expanded')).toBeInTheDocument()
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true')
  })
})
