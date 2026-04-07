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
