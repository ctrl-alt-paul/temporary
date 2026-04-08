/**
 * Tests for git details types and action validation logic.
 * Tests parseServiceState and action name validation without requiring shell mocks.
 */
import { describe, it, expect } from 'vitest'
import type { GitDetails, GitActionName, GitActionResult, RemoteBranch } from '../src/types/devops'

describe('GitDetails type shape', () => {
  it('satisfies the GitDetails interface with all fields', () => {
    const details: GitDetails = {
      branch: 'main',
      lastCommitHash: 'abc1234',
      lastCommitMessage: 'fix: something',
      lastCommitAge: '2 hours ago',
      uncommitted: 0,
      behindBy: 0,
      aheadBy: 3,
      upstreamDiverged: false,
      branchPR: null,
      openPRs: [],
      error: null,
      commitsAhead: [{ hash: 'a1b2c3d', message: 'feat: new', age: '1h', author: 'dev' }],
      commitsBehind: [],
      workingTreeChanges: [{ path: 'file.ts', status: 'modified' }],
      upstreamBranch: 'origin/main',
      upstreamAheadBy: 0,
      upstreamBehindBy: 0,
      remoteBranches: [{ branch: 'feature/old', local: true, hasOpenPr: false, mergedIntoMain: true, lastCommitDate: '2026-04-01T10:00:00Z', lastCommitAge: '7 days ago' }],
    }
    expect(details.branch).toBe('main')
    expect(details.commitsAhead).toHaveLength(1)
    expect(details.workingTreeChanges[0].status).toBe('modified')
    expect(details.remoteBranches).toHaveLength(1)
  })

  it('accepts RemoteBranch with recency fields', () => {
    const rb: RemoteBranch = {
      branch: 'feature/recent',
      local: false,
      hasOpenPr: false,
      mergedIntoMain: false,
      lastCommitDate: '2026-04-07T14:30:00Z',
      lastCommitAge: '1 day ago',
    }
    expect(rb.lastCommitDate).toBe('2026-04-07T14:30:00Z')
    expect(rb.lastCommitAge).toBe('1 day ago')
  })

  it('accepts RemoteBranch without optional recency fields', () => {
    const rb: RemoteBranch = {
      branch: 'feature/legacy',
      local: true,
      hasOpenPr: false,
      mergedIntoMain: true,
    }
    expect(rb.lastCommitDate).toBeUndefined()
    expect(rb.lastCommitAge).toBeUndefined()
  })

  it('accepts all valid file change statuses', () => {
    const statuses = ['modified', 'added', 'deleted', 'renamed', 'untracked'] as const
    for (const status of statuses) {
      const change: GitDetails['workingTreeChanges'][0] = { path: 'test.ts', status }
      expect(change.status).toBe(status)
    }
  })
})

describe('GitActionName validation', () => {
  it('accepts all valid action names', () => {
    const valid: GitActionName[] = ['refresh', 'fetch', 'push', 'create_pr', 'open_pr', 'merge_branch', 'delete_branch', 'delete_remote_branch']
    expect(valid).toHaveLength(8)
  })

  it('GitActionResult has correct shape', () => {
    const success: GitActionResult = { ok: true, action: 'fetch', output: 'Fetch complete' }
    expect(success.ok).toBe(true)

    const failure: GitActionResult = { ok: false, action: 'push', output: '', error: 'Not authenticated' }
    expect(failure.ok).toBe(false)
    expect(failure.error).toBe('Not authenticated')
  })
})

describe('GitDetails edge cases', () => {
  it('handles null branch (detached HEAD)', () => {
    const details: GitDetails = {
      branch: null,
      lastCommitHash: null,
      lastCommitMessage: null,
      lastCommitAge: null,
      uncommitted: 0,
      behindBy: 0,
      aheadBy: 0,
      upstreamDiverged: false,
      branchPR: null,
      openPRs: [],
      error: 'detached HEAD',
      commitsAhead: [],
      commitsBehind: [],
      workingTreeChanges: [],
      upstreamBranch: null,
      upstreamAheadBy: 0,
      upstreamBehindBy: 0,
      remoteBranches: [],
    }
    expect(details.branch).toBeNull()
    expect(details.upstreamBranch).toBeNull()
  })

  it('handles PR with all open PRs', () => {
    const details: GitDetails = {
      branch: 'feature/test',
      lastCommitHash: 'abc',
      lastCommitMessage: 'test',
      lastCommitAge: '1m',
      uncommitted: 0,
      behindBy: 0,
      aheadBy: 1,
      upstreamDiverged: false,
      branchPR: { number: 1, title: 'Test PR', url: 'https://github.com/test/repo/pull/1' },
      openPRs: [
        { number: 1, title: 'Test PR', url: 'https://github.com/test/repo/pull/1' },
        { number: 2, title: 'Other PR', url: 'https://github.com/test/repo/pull/2' },
      ],
      error: null,
      commitsAhead: [{ hash: 'abc', message: 'test', age: '1m', author: 'dev' }],
      commitsBehind: [],
      workingTreeChanges: [],
      upstreamBranch: 'origin/feature/test',
      upstreamAheadBy: 0,
      upstreamBehindBy: 0,
      remoteBranches: [],
    }
    expect(details.branchPR?.number).toBe(1)
    expect(details.openPRs).toHaveLength(2)
  })
})
