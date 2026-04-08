/**
 * Tests for the Git Operations Dialog components and supporting logic.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { GitOperationsDialog } from '../src/features/status-bar/GitOperationsDialog'
import { GitBranchChip } from '../src/features/status-bar/GitBranchChip'
import type { GitDetails, GitStatus, RemoteBranch } from '../src/types/devops'

// ── Mock the service layer ──

const mockDetails: GitDetails = {
  branch: 'openclaw/feature/test-branch',
  lastCommitHash: 'abc1234',
  lastCommitMessage: 'feat: add new feature',
  lastCommitAge: '2 hours ago',
  uncommitted: 3,
  behindBy: 2,
  aheadBy: 5,
  upstreamDiverged: false,
  branchPR: { number: 42, title: 'Add feature', url: 'https://github.com/test/repo/pull/42' },
  openPRs: [
    { number: 42, title: 'Add feature', url: 'https://github.com/test/repo/pull/42' },
    { number: 40, title: 'Fix bug', url: 'https://github.com/test/repo/pull/40' },
  ],
  error: null,
  commitsAhead: [
    { hash: 'abc1234', message: 'feat: add new feature', age: '2 hours ago', author: 'dev' },
    { hash: 'def5678', message: 'fix: bug fix', age: '3 hours ago', author: 'dev' },
  ],
  commitsBehind: [
    { hash: '111aaaa', message: 'chore: update deps', age: '1 day ago', author: 'bot' },
  ],
  workingTreeChanges: [
    { path: 'src/App.tsx', status: 'modified' },
    { path: 'src/new-file.ts', status: 'added' },
    { path: 'old-file.ts', status: 'deleted' },
  ],
  upstreamBranch: 'origin/openclaw/feature/test-branch',
  upstreamAheadBy: 0,
  upstreamBehindBy: 0,
  remoteBranches: [
    { branch: 'openclaw/feature/test-branch', local: true, hasOpenPr: true, prNumber: 42, mergedIntoMain: false, lastCommitDate: '2026-04-08T10:00:00Z', lastCommitAge: '2 hours ago' },
    { branch: 'openclaw/feature/other-pr', local: false, hasOpenPr: true, prNumber: 40, mergedIntoMain: false, lastCommitDate: '2026-04-07T15:00:00Z', lastCommitAge: '1 day ago' },
    { branch: 'openclaw/feature/recent-work', local: true, hasOpenPr: false, mergedIntoMain: false, lastCommitDate: '2026-04-08T08:00:00Z', lastCommitAge: '4 hours ago' },
    { branch: 'openclaw/feature/old-branch', local: true, hasOpenPr: false, mergedIntoMain: true, lastCommitDate: '2026-03-01T12:00:00Z', lastCommitAge: '38 days ago' },
    { branch: 'openclaw/feature/remote-only', local: false, hasOpenPr: false, mergedIntoMain: true, lastCommitDate: '2026-02-15T09:00:00Z', lastCommitAge: '52 days ago' },
  ],
}

vi.mock('../src/services/GitDetailsService', () => ({
  getGitDetails: vi.fn(() => Promise.resolve(mockDetails)),
  executeGitAction: vi.fn(() => Promise.resolve({ ok: true, action: 'fetch', output: 'Fetch complete' })),
}))

// ── Mock framer-motion to avoid animation issues in tests ──

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...filterMotionProps(props)}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))

function filterMotionProps(props: any) {
  const { initial, animate, exit, transition, layoutId, whileHover, whileTap, ...rest } = props
  return rest
}

// ── Mock useMediaQuery hooks ──

vi.mock('../src/hooks/useMediaQuery', () => ({
  useViewportClass: () => 'desktop',
  useIsDesktop: () => true,
  useIsNarrowMobile: () => false,
}))

function makeGit(overrides: Partial<GitStatus> = {}): GitStatus {
  return {
    branch: 'openclaw/feature/test-branch',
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

// ── GitBranchChip onClick tests ──

describe('GitBranchChip onClick', () => {
  it('calls onClick when clicked', () => {
    const onClick = vi.fn()
    render(<GitBranchChip git={makeGit()} onClick={onClick} />)
    const chip = screen.getByText('openclaw/feature/test-branch').closest('[role="button"]')
    expect(chip).toBeInTheDocument()
    fireEvent.click(chip!)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('has role=button when onClick is provided', () => {
    render(<GitBranchChip git={makeGit()} onClick={vi.fn()} />)
    expect(screen.getByRole('button')).toBeInTheDocument()
  })

  it('does not have role=button when onClick is not provided', () => {
    render(<GitBranchChip git={makeGit()} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('supports keyboard activation via Enter', () => {
    const onClick = vi.fn()
    render(<GitBranchChip git={makeGit()} onClick={onClick} />)
    const chip = screen.getByRole('button')
    fireEvent.keyDown(chip, { key: 'Enter' })
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

// ── GitOperationsDialog tests ──

describe('GitOperationsDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders nothing when not open', () => {
    const { container } = render(<GitOperationsDialog open={false} onClose={vi.fn()} />)
    expect(container.textContent).toBe('')
  })

  it('renders dialog with title when open', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Git Operations')).toBeInTheDocument()
    })
  })

  it('shows branch name in hero summary', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getAllByText('openclaw/feature/test-branch').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('shows ahead/behind stats in hero summary', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      const badges = screen.getByText('vs main').closest('span')
      expect(badges).toBeInTheDocument()
    })
  })

  it('shows PR number in hero summary', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getAllByText('PR #42').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('shows all tab triggers', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
      expect(screen.getByText('Commits')).toBeInTheDocument()
      expect(screen.getAllByText('PR').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText('Working Tree')).toBeInTheDocument()
      expect(screen.getByText('Actions')).toBeInTheDocument()
    })
  })

  it('does not show branch list on Overview tab', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    // Branch list should NOT be on overview
    expect(screen.queryByTestId('remote-branches-list')).not.toBeInTheDocument()
  })

  it('shows commits when Commits tab is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Commits'))
    await waitFor(() => {
      // "feat: add new feature" appears in hero summary too, so use getAllByText
      expect(screen.getAllByText('feat: add new feature').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText('fix: bug fix')).toBeInTheDocument()
    })
  })

  it('shows working tree changes when Working Tree tab is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Working Tree'))
    await waitFor(() => {
      expect(screen.getByText('src/App.tsx')).toBeInTheDocument()
      expect(screen.getByText('src/new-file.ts')).toBeInTheDocument()
    })
  })

  it('shows PR details when PR tab is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    const prTabTrigger = screen.getAllByText('PR').find(el => el.closest('button'))
    expect(prTabTrigger).toBeTruthy()
    fireEvent.click(prTabTrigger!)
    await waitFor(() => {
      expect(screen.getByText('Add feature')).toBeInTheDocument()
      expect(screen.getByText('Open on GitHub')).toBeInTheDocument()
    })
  })

  it('shows quick action buttons and workflow when Actions tab is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByText('Refresh')).toBeInTheDocument()
      expect(screen.getByText('Fetch')).toBeInTheDocument()
      expect(screen.getByText('Push')).toBeInTheDocument()
      expect(screen.getByText('Open PR')).toBeInTheDocument()
      // Section headers
      expect(screen.getByText('Quick actions')).toBeInTheDocument()
      expect(screen.getByText('Workflows')).toBeInTheDocument()
    })
  })

  it('shows merge workflow trigger and GitHub active branches section on non-main branch', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      const mergeTrigger = screen.getByTestId('merge-trigger')
      expect(mergeTrigger).toBeInTheDocument()
      expect(mergeTrigger).not.toBeDisabled()
      expect(screen.getByText('GitHub branches')).toBeInTheDocument()
      expect(screen.getByTestId('remote-branches-list')).toBeInTheDocument()
    })
  })

  it('shows active branches by default in Actions tab (open PRs + current + recent)', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('remote-branches-list')).toBeInTheDocument()
    })
    const list = screen.getByTestId('remote-branches-list')
    // Active branches: test-branch (current + PR), other-pr (PR), recent-work (recent, not merged)
    expect(list.textContent).toContain('openclaw/feature/test-branch')
    expect(list.textContent).toContain('openclaw/feature/other-pr')
    expect(list.textContent).toContain('openclaw/feature/recent-work')
    // Merged branches should be hidden by default
    expect(list.textContent).not.toContain('openclaw/feature/old-branch')
    expect(list.textContent).not.toContain('openclaw/feature/remote-only')
  })

  it('shows all branches when Show all toggle is clicked in Actions tab', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('remote-branches-toggle')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('remote-branches-toggle'))
    await waitFor(() => {
      const list = screen.getByTestId('remote-branches-list')
      expect(list.textContent).toContain('openclaw/feature/old-branch')
      expect(list.textContent).toContain('openclaw/feature/remote-only')
      expect(list.textContent).toContain('openclaw/feature/test-branch')
      expect(list.textContent).toContain('openclaw/feature/other-pr')
      expect(list.textContent).toContain('openclaw/feature/recent-work')
    })
  })

  it('shows correct badges per branch row in Actions tab', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('remote-branches-list')).toBeInTheDocument()
    })
    // All active branches should have a GitHub badge (3 active)
    const githubBadges = screen.getAllByText('GitHub')
    expect(githubBadges.length).toBeGreaterThanOrEqual(3)
    // Current branch should show "current" badge
    expect(screen.getByText('current')).toBeInTheDocument()
    // local badge for test-branch and recent-work (both have local: true)
    const localBadges = screen.getAllByText('local')
    expect(localBadges.length).toBeGreaterThanOrEqual(2)
    // recent-work should have a "recent" badge (not a PR, not current)
    expect(screen.getByText('recent')).toBeInTheDocument()
  })

  it('shows merge confirmation panel when merge trigger is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('merge-trigger')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('merge-trigger'))
    await waitFor(() => {
      const confirm = screen.getByTestId('merge-confirm')
      expect(confirm).toBeInTheDocument()
      expect(screen.getByText('Confirm merge')).toBeInTheDocument()
      expect(screen.getAllByText('Cancel').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('shows branch list with delete buttons in Actions tab', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      // Active branches shown by default (test-branch appears in hero too, so use getAllByText)
      expect(screen.getAllByText('openclaw/feature/test-branch').length).toBeGreaterThanOrEqual(1)
      expect(screen.getAllByText('openclaw/feature/other-pr').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch')).toBeInTheDocument()
    })
  })

  it('cancels merge confirmation when Cancel is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('merge-trigger')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('merge-trigger'))
    await waitFor(() => {
      expect(screen.getByTestId('merge-confirm')).toBeInTheDocument()
    })
    // Find the Cancel button inside the merge confirm panel
    const mergeConfirm = screen.getByTestId('merge-confirm')
    const cancelBtn = mergeConfirm.querySelector('button:last-child')!
    fireEvent.click(cancelBtn)
    await waitFor(() => {
      expect(screen.queryByTestId('merge-confirm')).not.toBeInTheDocument()
      expect(screen.getByTestId('merge-trigger')).toBeInTheDocument()
    })
  })

  it('shows confirmation for specific branch when delete icon is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch'))
    await waitFor(() => {
      const confirm = screen.getByTestId('cleanup-confirm-openclaw/feature/test-branch')
      expect(confirm).toBeInTheDocument()
      expect(screen.getByText('Confirm delete')).toBeInTheDocument()
      expect(screen.getAllByText('Cancel').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('cancels branch delete confirmation when Cancel is clicked', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch'))
    await waitFor(() => {
      expect(screen.getByTestId('cleanup-confirm-openclaw/feature/test-branch')).toBeInTheDocument()
    })
    const confirm = screen.getByTestId('cleanup-confirm-openclaw/feature/test-branch')
    const cancelBtn = confirm.querySelector('button:last-child')!
    fireEvent.click(cancelBtn)
    await waitFor(() => {
      expect(screen.queryByTestId('cleanup-confirm-openclaw/feature/test-branch')).not.toBeInTheDocument()
      expect(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch')).toBeInTheDocument()
    })
  })

  it('calls merge_branch action when Confirm merge is clicked', async () => {
    const { executeGitAction } = await import('../src/services/GitDetailsService')
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('merge-trigger')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('merge-trigger'))
    await waitFor(() => {
      expect(screen.getByText('Confirm merge')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Confirm merge'))
    await waitFor(() => {
      expect(executeGitAction).toHaveBeenCalledWith('merge_branch', undefined)
    })
  })

  it('calls delete_remote_branch action with targetBranch when Confirm delete is clicked', async () => {
    const { executeGitAction } = await import('../src/services/GitDetailsService')
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch'))
    await waitFor(() => {
      expect(screen.getByText('Confirm delete')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Confirm delete'))
    await waitFor(() => {
      expect(executeGitAction).toHaveBeenCalledWith('delete_remote_branch', { targetBranch: 'openclaw/feature/test-branch' })
    })
  })

  it('shows merge confirmation details including branch name', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('merge-trigger')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('merge-trigger'))
    await waitFor(() => {
      const confirm = screen.getByTestId('merge-confirm')
      expect(confirm).toBeInTheDocument()
      expect(confirm.textContent).toContain('openclaw/feature/test-branch')
      expect(confirm.textContent).toContain('main')
    })
  })

  it('shows delete confirmation details including branch name and what will be deleted', async () => {
    render(<GitOperationsDialog open={true} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Overview')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Actions'))
    await waitFor(() => {
      expect(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByTestId('cleanup-delete-openclaw/feature/test-branch'))
    await waitFor(() => {
      const confirm = screen.getByTestId('cleanup-confirm-openclaw/feature/test-branch')
      expect(confirm).toBeInTheDocument()
      expect(confirm.textContent).toContain('openclaw/feature/test-branch')
      expect(confirm.textContent).toContain('Delete remote branch on origin')
      expect(confirm.textContent).toContain('Delete local branch')
    })
  })
})

// ── Type-level tests (compile-time correctness) ──

describe('GitDetails type', () => {
  it('has all required fields', () => {
    const details: GitDetails = mockDetails
    expect(details.commitsAhead).toHaveLength(2)
    expect(details.commitsBehind).toHaveLength(1)
    expect(details.workingTreeChanges).toHaveLength(3)
    expect(details.upstreamBranch).toBe('origin/openclaw/feature/test-branch')
    expect(details.upstreamAheadBy).toBe(0)
    expect(details.upstreamBehindBy).toBe(0)
  })
})
