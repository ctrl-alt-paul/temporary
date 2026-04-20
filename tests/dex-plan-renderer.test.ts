/**
 * Phase E §04 §3.2 — plan renderer tests (sub-step C).
 * Verifies the markdown body the chat UI sees: tasks section, budget line,
 * risks, options. Pure function, no DB fixtures needed.
 */
import { describe, it, expect } from 'vitest'
import { renderPlanMarkdown } from '../server/services/dex/planRenderer.js'

function mkPlan(overrides: Partial<any> = {}) {
  return {
    id: 'pln-1',
    kind: 'completion',
    project_id: 'proj-1',
    intent: { intent: 'complete_project', params: { project_name: 'Gloworm' } },
    tasks: [
      {
        task_id: 't1',
        title: 'Scaffold app',
        decision: {
          chosen: { tier: 2, engine: 'codex', model: null },
          effective_floor: 3,
        },
        estimated_duration_min: 5,
        estimated_cost_usd: 0.10,
        scheduled_at: null,
        block_end: null,
      },
      {
        task_id: 't2',
        title: 'Write feature',
        decision: {
          chosen: { tier: 1, engine: 'claude-code', model: 'sonnet' },
          effective_floor: 2,
        },
        estimated_duration_min: 10,
        estimated_cost_usd: 0.25,
        scheduled_at: null,
        block_end: null,
      },
    ],
    aggregates: {
      total_cost_usd: 0.35,
      total_duration_min: 15,
      worst_case_duration_min: 20,
      budget_pct_after: 10,
      credits_required_by_provider: { openai: 1, claude: 1 },
      tier_distribution: { 1: 1, 2: 1, 3: 0 },
    },
    risks: [],
    options: [
      { label: 'Approve and begin', action: 'approve_execute' },
      { label: 'Cancel', action: 'cancel' },
    ],
    created_at: '2026-04-17T12:00:00Z',
    ...overrides,
  }
}

describe('renderPlanMarkdown — core sections', () => {
  it('renders a header with kind + project name', () => {
    const md = renderPlanMarkdown(mkPlan(), { projectName: 'Gloworm 2.0' })
    expect(md).toContain('## Plan: completion — Gloworm 2.0')
  })

  it('falls back to project_id when no name provided', () => {
    const md = renderPlanMarkdown(mkPlan())
    expect(md).toContain('## Plan: completion — proj-1')
  })

  it('renders the canonical table with Engine and Model columns', () => {
    const md = renderPlanMarkdown(mkPlan())
    // Header row is canonical — Stage, Engine, Model, Duration, Cost for
    // pipeline-mode (no scheduled_at). Gloworm bug fix.
    expect(md).toContain('| # | Task | Stage | Engine | Model | Duration | Cost |')
    expect(md).toMatch(/\| 1 \| Scaffold app \| .+ \| `codex` \| — \| 5m \| \$0\.10 \|/)
    expect(md).toMatch(/\| 2 \| Write feature \| .+ \| `claude-code` \| sonnet \| 10m \| \$0\.25 \|/)
  })

  it('adds Start + End columns when tasks have scheduled_at', () => {
    const plan = mkPlan()
    plan.tasks[0].scheduled_at = '2026-04-17T12:00:00.000Z'
    plan.tasks[0].block_end = '2026-04-17T12:15:00.000Z'
    plan.tasks[1].scheduled_at = '2026-04-17T12:15:00.000Z'
    plan.tasks[1].block_end = '2026-04-17T12:30:00.000Z'
    const md = renderPlanMarkdown(plan)
    expect(md).toContain('| # | Task | Stage | Engine | Model | Start | End | Cost |')
    expect(md).toContain('12:00')
    expect(md).toContain('12:30')
  })

  it('flags tasks at floor with a warning glyph next to the title', () => {
    const plan = mkPlan()
    plan.tasks[0].decision.chosen.tier = 2
    plan.tasks[0].decision.effective_floor = 2 // chosen also 2 → at floor
    const md = renderPlanMarkdown(plan)
    expect(md).toContain('⚠️')
  })

  it('shows budget pct + credits pressure line', () => {
    const md = renderPlanMarkdown(mkPlan())
    expect(md).toContain('**Budget after:** 10%')
    expect(md).toContain('openai: 1')
    expect(md).toContain('claude: 1')
  })

  it('includes risks when present', () => {
    const plan = mkPlan({ risks: ['Task at tier floor', 'Credits low'] })
    const md = renderPlanMarkdown(plan)
    expect(md).toContain('**Risks:**')
    expect(md).toContain('- Task at tier floor')
    expect(md).toContain('- Credits low')
  })

  it('omits risks section when empty', () => {
    const md = renderPlanMarkdown(mkPlan({ risks: [] }))
    expect(md).not.toContain('**Risks:**')
  })

  it('renders options as inline button labels', () => {
    const md = renderPlanMarkdown(mkPlan())
    expect(md).toContain('**Options:** [Approve and begin] [Cancel]')
  })
})

describe('renderPlanMarkdown — empty tasks variants', () => {
  it('shows explanatory note for review kind with no tasks', () => {
    const plan = mkPlan({ kind: 'review', tasks: [], aggregates: {
      total_cost_usd: 0, total_duration_min: 0, worst_case_duration_min: 0,
      budget_pct_after: 0, credits_required_by_provider: {}, tier_distribution: { 1: 0, 2: 0, 3: 0 },
    } })
    const md = renderPlanMarkdown(plan)
    expect(md).toContain('tasks via Dex tools in Group 3')
  })

  it('shows generic "no matching tasks" for completion with no tasks', () => {
    const plan = mkPlan({ tasks: [], aggregates: {
      total_cost_usd: 0, total_duration_min: 0, worst_case_duration_min: 0,
      budget_pct_after: 0, credits_required_by_provider: {}, tier_distribution: { 1: 0, 2: 0, 3: 0 },
    } })
    const md = renderPlanMarkdown(plan)
    expect(md).toContain('No matching tasks found')
  })
})
