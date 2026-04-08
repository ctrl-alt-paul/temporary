// DevOps page types — PR, git status, and project shapes for the DevOps view.

export interface PR {
  number: number
  title: string
  url: string
}

export interface GitStatus {
  branch: string | null
  lastCommitHash: string | null
  lastCommitMessage: string | null
  lastCommitAge: string | null
  uncommitted: number
  behindBy: number
  aheadBy: number
  upstreamDiverged: boolean
  branchPR: PR | null
  openPRs: PR[]
  error: string | null
}

// ── Git details (extended info for Git Operations Dialog) ──

export interface GitCommitSummary {
  hash: string
  message: string
  age: string
  author: string
}

export interface GitFileChange {
  path: string
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'
}

export interface RemoteBranch {
  branch: string
  local: boolean
  hasOpenPr: boolean
  prNumber?: number
  mergedIntoMain: boolean
  /** ISO-8601 timestamp of the last commit on this branch. */
  lastCommitDate?: string
  /** Human-readable age of the last commit, e.g. "2 hours ago". */
  lastCommitAge?: string
}

export interface GitDetails {
  branch: string | null
  lastCommitHash: string | null
  lastCommitMessage: string | null
  lastCommitAge: string | null
  uncommitted: number
  behindBy: number
  aheadBy: number
  upstreamDiverged: boolean
  branchPR: PR | null
  openPRs: PR[]
  error: string | null
  commitsAhead: GitCommitSummary[]
  commitsBehind: GitCommitSummary[]
  workingTreeChanges: GitFileChange[]
  upstreamBranch: string | null
  upstreamAheadBy: number
  upstreamBehindBy: number
  remoteBranches: RemoteBranch[]
}

export type GitActionName = 'refresh' | 'fetch' | 'push' | 'create_pr' | 'open_pr' | 'merge_branch' | 'delete_branch' | 'delete_remote_branch'

export interface GitActionResult {
  ok: boolean
  action: GitActionName
  output: string
  error?: string
}

export interface DevOpsProject {
  id: string
  name: string
  slug: string | null
  description: string | null
  path: string | null
  runtime_type: string | null
  service_name: string | null
  port: number | null
  ports: { label: string; port: number }[]
  github_repo: string | null
  published_url: string | null
  tech_stack: string[]
  stage: string
  status: string
  state: 'running' | 'stopped' | 'failed' | 'not-installed' | 'none' | 'unknown'
  autoStart: boolean
  git?: GitStatus
}
