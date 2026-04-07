/**
 * Tests for the GitBranchChip component rendering logic.
 */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { GitBranchChip } from '../src/features/status-bar/GitBranchChip'
import type { GitStatus } from '../src/types/devops'

function makeGit(overrides: Partial<GitStatus> = {}): GitStatus {
  return {
    branch: 'openclaw/feature/calendar-scheduler',
    lastCommitHash: 'abc1234',
    lastCommitMessage: 'fix: something',
    lastCommitAge: '2 hours ago',
    uncommitted: 0,
    behindBy: 0,
    aheadBy: 0,
    upstreamDiverged: false,
    branchPR: null,
    openPRs: [],
    error: null,
    ...overrides,
  }
}

describe('GitBranchChip', () => {
  it('renders full branch name by default', () => {
    render(<GitBranchChip git={makeGit()} />)
    expect(screen.getByText('openclaw/feature/calendar-scheduler')).toBeInTheDocument()
  })

  it('renders shortened branch name when compact', () => {
    render(<GitBranchChip git={makeGit()} compact />)
    expect(screen.getByText('calendar-scheduler')).toBeInTheDocument()
    expect(screen.queryByText('openclaw/feature/calendar-scheduler')).not.toBeInTheDocument()
  })

  it('shows ahead count with + prefix', () => {
    render(<GitBranchChip git={makeGit({ aheadBy: 10 })} />)
    expect(screen.getByText('+10')).toBeInTheDocument()
  })

  it('shows behind count with - prefix', () => {
    render(<GitBranchChip git={makeGit({ behindBy: 3 })} />)
    expect(screen.getByText('-3')).toBeInTheDocument()
  })

  it('shows uncommitted dot indicator when dirty', () => {
    const { container } = render(<GitBranchChip git={makeGit({ uncommitted: 2 })} />)
    const dot = container.querySelector('[title="2 uncommitted"]')
    expect(dot).toBeInTheDocument()
  })

  it('returns null when branch is null', () => {
    const { container } = render(<GitBranchChip git={makeGit({ branch: null })} />)
    expect(container.firstChild).toBeNull()
  })

  it('shows ahead count even when zero', () => {
    render(<GitBranchChip git={makeGit({ aheadBy: 0 })} />)
    expect(screen.getByText('+0')).toBeInTheDocument()
  })

  it('hides behind count when zero', () => {
    render(<GitBranchChip git={makeGit({ behindBy: 0 })} />)
    expect(screen.queryByText('−0')).not.toBeInTheDocument()
  })

  it('shows both ahead and behind simultaneously', () => {
    render(<GitBranchChip git={makeGit({ aheadBy: 5, behindBy: 2 })} />)
    expect(screen.getByText('+5')).toBeInTheDocument()
    expect(screen.getByText('-2')).toBeInTheDocument()
  })

  it('shows sync dot when upstream diverged', () => {
    const { container } = render(<GitBranchChip git={makeGit({ upstreamDiverged: true })} />)
    const dot = container.querySelector('[title="Out of sync with remote branch"]')
    expect(dot).toBeInTheDocument()
  })

  it('hides sync dot when upstream is in sync', () => {
    const { container } = render(<GitBranchChip git={makeGit({ upstreamDiverged: false })} />)
    const dot = container.querySelector('[title="Out of sync with remote branch"]')
    expect(dot).not.toBeInTheDocument()
  })

  it('shows PR badge when branchPR is set', () => {
    render(<GitBranchChip git={makeGit({ branchPR: { number: 42, title: 'Add feature', url: 'https://github.com/test/repo/pull/42' } })} />)
    expect(screen.getByText('PR')).toBeInTheDocument()
  })

  it('shows PR title in badge tooltip', () => {
    const { container } = render(<GitBranchChip git={makeGit({ branchPR: { number: 42, title: 'Add feature', url: 'https://github.com/test/repo/pull/42' } })} />)
    const badge = container.querySelector('[title="PR #42: Add feature"]')
    expect(badge).toBeInTheDocument()
  })

  it('hides PR badge when branchPR is null', () => {
    render(<GitBranchChip git={makeGit({ branchPR: null })} />)
    expect(screen.queryByText('PR')).not.toBeInTheDocument()
  })

  it('shows sync dot and PR badge together', () => {
    const { container } = render(
      <GitBranchChip git={makeGit({
        upstreamDiverged: true,
        branchPR: { number: 7, title: 'Fix bug', url: 'https://github.com/test/repo/pull/7' },
      })} />
    )
    expect(container.querySelector('[title="Out of sync with remote branch"]')).toBeInTheDocument()
    expect(screen.getByText('PR')).toBeInTheDocument()
  })
})
