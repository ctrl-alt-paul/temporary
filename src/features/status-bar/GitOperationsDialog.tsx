/**
 * Git Operations Dialog — launched by clicking the status-bar git chip.
 * Shows branch info, commits, PR, working tree, and curated actions.
 * @module features/status-bar/GitOperationsDialog
 */
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'
import { Modal } from '@/components/ui/Modal'
import { Badge } from '@/components/ui/Badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs'
import { useGitDetails } from './useGitDetails'
import type { GitDetails, GitActionName, GitActionResult, GitCommitSummary, GitFileChange, RemoteBranch } from '@/types/devops'
import {
  GitBranch, GitCommit, GitPullRequest, FolderTree, Zap,
  RefreshCw, Download, Upload, Plus, ExternalLink, Loader2,
  CheckCircle2, AlertCircle, Circle, GitMerge, ChevronRight,
  Terminal, Trash2, Eye, EyeOff,
} from 'lucide-react'

interface GitOperationsDialogProps {
  open: boolean
  onClose: () => void
}

export function GitOperationsDialog({ open, onClose }: GitOperationsDialogProps) {
  const { details, loading, error, actionLog, refresh, runAction, clearLog } = useGitDetails()

  useEffect(() => {
    if (open) refresh()
  }, [open, refresh])

  return (
    <Modal open={open} onClose={onClose} title="Git Operations" size="lg">
      {loading && !details ? (
        <div className="flex items-center justify-center py-16 text-text-tertiary gap-2">
          <Loader2 size={16} className="animate-spin text-accent-cyan" />
          <span className="text-sm">Loading git details…</span>
        </div>
      ) : error && !details ? (
        <div className="flex flex-col items-center justify-center py-16 gap-2">
          <AlertCircle size={20} className="text-accent-red" />
          <p className="text-sm text-accent-red">{error}</p>
        </div>
      ) : details ? (
        <div className="flex flex-col gap-5 min-h-0 flex-1">
          <HeroSummary details={details} loading={loading} />
          <Tabs defaultValue="overview" className="flex flex-col min-h-0 flex-1">
            <TabsList className="flex-wrap">
              <TabsTrigger value="overview">
                <span className="flex items-center gap-1.5"><GitBranch size={13} /> Overview</span>
              </TabsTrigger>
              <TabsTrigger value="commits">
                <span className="flex items-center gap-1.5"><GitCommit size={13} /> Commits</span>
              </TabsTrigger>
              <TabsTrigger value="pr">
                <span className="flex items-center gap-1.5"><GitPullRequest size={13} /> PR</span>
              </TabsTrigger>
              <TabsTrigger value="tree">
                <span className="flex items-center gap-1.5"><FolderTree size={13} /> Working Tree</span>
              </TabsTrigger>
              <TabsTrigger value="actions">
                <span className="flex items-center gap-1.5"><Zap size={13} /> Actions</span>
              </TabsTrigger>
            </TabsList>

            <div className="flex-1 min-h-0 overflow-auto mt-4">
              <TabsContent value="overview" className="pb-2">
                <OverviewTab details={details} />
              </TabsContent>
              <TabsContent value="commits" className="pb-2">
                <CommitsTab details={details} />
              </TabsContent>
              <TabsContent value="pr" className="pb-2">
                <PRTab details={details} />
              </TabsContent>
              <TabsContent value="tree" className="pb-2">
                <WorkingTreeTab details={details} />
              </TabsContent>
              <TabsContent value="actions" className="pb-2">
                <ActionsTab
                  details={details}
                  actionLog={actionLog}
                  onAction={runAction}
                  onRefresh={refresh}
                  onClearLog={clearLog}
                />
              </TabsContent>
            </div>
          </Tabs>
        </div>
      ) : null}
    </Modal>
  )
}

// ── Hero Summary ──

function HeroSummary({ details, loading }: { details: GitDetails; loading: boolean }) {
  const d = details
  const isMain = d.branch === 'main' || d.branch === 'master'
  return (
    <div
      className="rounded-lg border border-accent-cyan/20 bg-gradient-to-br from-bg-tertiary/60 via-bg-tertiary/30 to-transparent p-4 space-y-3"
      style={{ boxShadow: '0 0 24px rgba(0, 240, 255, 0.04)' }}
    >
      {/* Hero row: branch + status indicators */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div
            className="w-7 h-7 rounded-md bg-accent-cyan/10 flex items-center justify-center"
            style={{ boxShadow: '0 0 8px rgba(0, 240, 255, 0.15)' }}
          >
            <GitBranch size={15} className="text-accent-cyan" />
          </div>
          <span
            className="font-bold text-sm text-text-primary tracking-tight"
            style={{ textShadow: tokens.glow.textCyan }}
          >
            {d.branch || 'detached'}
          </span>
        </div>

        {isMain && <Badge variant="amber">main</Badge>}
        {d.branchPR && (
          <Badge variant="green" dot>PR #{d.branchPR.number}</Badge>
        )}

        {loading && <Loader2 size={12} className="animate-spin text-accent-cyan ml-auto" />}
      </div>

      {/* Stat badges strip */}
      <div className="flex items-center gap-2 flex-wrap">
        <StatBadge label="vs main" ahead={d.aheadBy} behind={d.behindBy} />
        {d.upstreamBranch && (
          <StatBadge
            label="upstream"
            ahead={d.upstreamAheadBy}
            behind={d.upstreamBehindBy}
            diverged={d.upstreamDiverged}
          />
        )}
        <Badge variant={d.uncommitted > 0 ? 'amber' : 'default'} dot={d.uncommitted > 0}>
          {d.uncommitted} uncommitted
        </Badge>
      </div>

      {/* Last commit strip */}
      {d.lastCommitMessage && (
        <div className="flex items-center gap-2 pt-2 border-t border-border/20">
          <GitCommit size={11} className="text-text-tertiary shrink-0" />
          <span className="text-[11px] text-text-tertiary truncate" title={d.lastCommitMessage}>
            <code className="font-mono text-accent-cyan/80">{d.lastCommitHash}</code>
            <span className="mx-1.5 text-border">—</span>
            <span className="text-text-secondary">{d.lastCommitMessage}</span>
          </span>
          {d.lastCommitAge && (
            <span className="text-[10px] text-text-tertiary shrink-0 ml-auto">{d.lastCommitAge}</span>
          )}
        </div>
      )}
    </div>
  )
}

function StatBadge({ label, ahead, behind, diverged }: {
  label: string; ahead: number; behind: number; diverged?: boolean
}) {
  const variant = diverged ? 'purple' : ahead > 0 ? 'cyan' : behind > 0 ? 'amber' : 'default'
  return (
    <Badge variant={variant}>
      {label} <span className="font-bold tabular-nums ml-0.5">+{ahead}</span>
      <span className="text-text-tertiary">/</span>
      <span className="font-bold tabular-nums">-{behind}</span>
    </Badge>
  )
}

// ── Section wrapper ──

function Section({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-lg border border-border/40 bg-bg-tertiary/25', className)}>
      {title && (
        <div className="px-3 py-2 border-b border-border/30">
          <h4 className="text-[11px] font-semibold text-text-secondary uppercase tracking-wider">{title}</h4>
        </div>
      )}
      {children}
    </div>
  )
}

// ── Overview Tab ──

function OverviewTab({ details }: { details: GitDetails }) {
  const d = details
  const rows: [string, React.ReactNode][] = [
    ['Branch', <span className="font-mono font-medium text-accent-cyan">{d.branch}</span>],
    ['Last commit', d.lastCommitHash ? (
      <span>
        <code className="text-accent-cyan font-mono">{d.lastCommitHash}</code>
        <span className="text-text-tertiary mx-1">—</span>
        {d.lastCommitMessage}
        <span className="text-text-tertiary ml-1">({d.lastCommitAge})</span>
      </span>
    ) : null],
    ['Ahead of main', <span className={cn('font-bold tabular-nums', d.aheadBy > 0 && 'text-accent-cyan')}>{d.aheadBy} commit{d.aheadBy !== 1 ? 's' : ''}</span>],
    ['Behind main', <span className={cn('font-bold tabular-nums', d.behindBy > 0 && 'text-accent-amber')}>{d.behindBy} commit{d.behindBy !== 1 ? 's' : ''}</span>],
    ['Upstream', d.upstreamBranch ? (
      <span>
        <span className="font-mono">{d.upstreamBranch}</span>
        <span className="text-text-tertiary ml-2">+{d.upstreamAheadBy} / -{d.upstreamBehindBy}</span>
      </span>
    ) : <span className="text-text-tertiary">none</span>],
    ['Uncommitted', <span className={cn('font-bold tabular-nums', d.uncommitted > 0 && 'text-accent-amber')}>{d.uncommitted} change{d.uncommitted !== 1 ? 's' : ''}</span>],
    ['Working tree', d.uncommitted === 0 ? (
      <span className="flex items-center gap-1 text-accent-green"><CheckCircle2 size={11} /> clean</span>
    ) : (
      <span className="flex items-center gap-1 text-accent-amber"><AlertCircle size={11} /> {d.uncommitted} modified</span>
    )],
    ['Pull request', d.branchPR ? (
      <span className="flex items-center gap-1.5">
        <span className="font-bold text-accent-green" style={{ textShadow: tokens.glow.textGreen }}>#{d.branchPR.number}</span>
        {d.branchPR.title}
      </span>
    ) : <span className="text-text-tertiary">none</span>],
  ]

  return (
    <div className="space-y-4">
      <Section>
        <div className="divide-y divide-border/20">
          {rows.map(([label, value]) => (
            <div key={label} className="flex gap-3 text-xs px-3 py-2">
              <span className="text-text-tertiary w-32 shrink-0">{label}</span>
              <span className="text-text-primary break-all min-w-0">{value ?? '—'}</span>
            </div>
          ))}
        </div>
      </Section>
    </div>
  )
}

// ── (RemoteBranchesCard removed — branch management lives in Actions tab) ──

// ── Commits Tab ──

function CommitsTab({ details }: { details: GitDetails }) {
  return (
    <div className="space-y-4">
      <CommitList
        title={`Ahead of main (${details.commitsAhead.length})`}
        commits={details.commitsAhead}
        emptyText="No commits ahead of origin/main"
        accent="cyan"
      />
      <CommitList
        title={`Behind main (${details.commitsBehind.length})`}
        commits={details.commitsBehind}
        emptyText="Up to date with origin/main"
        accent="amber"
      />
    </div>
  )
}

function CommitList({ title, commits, emptyText, accent }: {
  title: string; commits: GitCommitSummary[]; emptyText: string; accent: 'cyan' | 'amber'
}) {
  return (
    <Section title={title}>
      {commits.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-6 px-3">
          <CheckCircle2 size={14} className="text-text-tertiary" />
          <p className="text-xs text-text-tertiary">{emptyText}</p>
        </div>
      ) : (
        <div className="max-h-[220px] overflow-auto divide-y divide-border/15">
          {commits.map((c, i) => (
            <div key={`${c.hash}-${i}`} className="flex items-start gap-2.5 text-xs px-3 py-2 hover:bg-bg-hover/30 transition-colors">
              <code className={cn(
                'font-mono shrink-0 font-medium',
                accent === 'cyan' ? 'text-accent-cyan' : 'text-accent-amber'
              )}>{c.hash}</code>
              <span className="text-text-primary flex-1 truncate">{c.message}</span>
              <span className="text-text-tertiary shrink-0 text-[11px]">{c.age}</span>
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

// ── PR Tab ──

function PRTab({ details }: { details: GitDetails }) {
  const pr = details.branchPR
  if (!pr) {
    return (
      <Section>
        <div className="flex flex-col items-center justify-center py-10 gap-2">
          <GitPullRequest size={28} className="text-text-tertiary/50" />
          <p className="text-sm text-text-tertiary">No PR for this branch</p>
        </div>
      </Section>
    )
  }
  return (
    <div className="space-y-4">
      <Section>
        <div className="p-3 space-y-3">
          <div className="flex items-start gap-2.5">
            <span
              className="text-accent-green font-bold text-sm shrink-0"
              style={{ textShadow: tokens.glow.textGreen }}
            >
              #{pr.number}
            </span>
            <span className="text-text-primary text-sm font-medium leading-snug">{pr.title}</span>
          </div>
          <a
            href={pr.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-accent-cyan hover:text-accent-cyan/80 transition-colors"
          >
            <ExternalLink size={11} /> Open on GitHub
          </a>
        </div>
      </Section>

      {details.openPRs.length > 1 && (
        <Section title="Other open PRs">
          <div className="divide-y divide-border/15">
            {details.openPRs.filter(p => p.number !== pr.number).map(p => (
              <div key={p.number} className="flex items-center gap-2.5 text-xs px-3 py-2 hover:bg-bg-hover/30 transition-colors">
                <span className="text-accent-green font-bold shrink-0">#{p.number}</span>
                <span className="text-text-primary flex-1 truncate">{p.title}</span>
                <a href={p.url} target="_blank" rel="noopener noreferrer"
                  className="text-accent-cyan hover:text-accent-cyan/80 transition-colors p-1">
                  <ExternalLink size={11} />
                </a>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}

// ── Working Tree Tab ──

function WorkingTreeTab({ details }: { details: GitDetails }) {
  const changes = details.workingTreeChanges
  if (changes.length === 0) {
    return (
      <Section>
        <div className="flex flex-col items-center justify-center py-10 gap-2">
          <CheckCircle2 size={28} className="text-accent-green/40" />
          <p className="text-sm text-text-tertiary">Working tree is clean</p>
        </div>
      </Section>
    )
  }

  return (
    <Section title={`${changes.length} change${changes.length !== 1 ? 's' : ''}`}>
      <div className="max-h-[300px] overflow-auto divide-y divide-border/15">
        {changes.map((c, i) => (
          <FileChangeRow key={`${c.path}-${i}`} change={c} />
        ))}
      </div>
    </Section>
  )
}

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  modified: { label: 'M', className: 'text-accent-amber bg-accent-amber/10' },
  added: { label: 'A', className: 'text-accent-green bg-accent-green/10' },
  deleted: { label: 'D', className: 'text-accent-red bg-accent-red/10' },
  renamed: { label: 'R', className: 'text-accent-purple bg-accent-purple/10' },
  untracked: { label: '?', className: 'text-text-tertiary bg-bg-tertiary' },
}

function FileChangeRow({ change }: { change: GitFileChange }) {
  const style = STATUS_STYLES[change.status] || STATUS_STYLES.modified
  return (
    <div className="flex items-center gap-2.5 text-xs px-3 py-2 hover:bg-bg-hover/30 transition-colors">
      <code className={cn('font-mono font-bold w-5 h-5 rounded flex items-center justify-center text-[10px]', style.className)}>
        {style.label}
      </code>
      <span className="text-text-primary font-mono text-[11px] truncate">{change.path}</span>
    </div>
  )
}

// ── Actions Tab ──

interface ActionsTabProps {
  details: GitDetails
  actionLog: GitActionResult[]
  onAction: (action: GitActionName, opts?: { targetBranch?: string }) => Promise<void>
  onRefresh: () => Promise<void>
  onClearLog: () => void
}

function ActionsTab({ details, actionLog, onAction, onRefresh, onClearLog }: ActionsTabProps) {
  const [mergeConfirm, setMergeConfirm] = useState(false)
  const [mergeRunning, setMergeRunning] = useState(false)
  const isMain = details.branch === 'main' || details.branch === 'master'

  const handleMerge = async () => {
    setMergeRunning(true)
    try {
      await onAction('merge_branch')
    } finally {
      setMergeRunning(false)
      setMergeConfirm(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Quick actions */}
      <div>
        <h4 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-widest mb-2 px-0.5">
          Quick actions
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <ActionButton icon={RefreshCw} label="Refresh" desc="Reload status" onClick={onRefresh} />
          <ActionButton icon={Download} label="Fetch" desc="Fetch origin" onClick={() => onAction('fetch')} />
          <ActionButton icon={Upload} label="Push" desc="Push branch" onClick={() => onAction('push')} accent="cyan" />
          {details.branchPR ? (
            <ActionButton
              icon={ExternalLink}
              label="Open PR"
              desc={`#${details.branchPR.number}`}
              onClick={() => {
                if (details.branchPR?.url) window.open(details.branchPR.url, '_blank')
              }}
              accent="green"
            />
          ) : (
            <ActionButton icon={Plus} label="Create PR" desc="Open new PR" onClick={() => onAction('create_pr')} accent="green" />
          )}
        </div>
      </div>

      {/* Workflows */}
      <div>
        <h4 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-widest mb-2 px-0.5">
          Workflows
        </h4>
        <div className="space-y-2">
          <MergeBranchWorkflow
            branch={details.branch}
            isMain={isMain}
            uncommitted={details.uncommitted}
            confirming={mergeConfirm}
            running={mergeRunning}
            onRequestConfirm={() => setMergeConfirm(true)}
            onCancel={() => setMergeConfirm(false)}
            onConfirm={handleMerge}
          />
        </div>
      </div>

      {/* GitHub active branches */}
      <GitHubBranchesSection
        branches={details.remoteBranches}
        currentBranch={details.branch}
        onDelete={(branch) => onAction('delete_remote_branch', { targetBranch: branch })}
      />

      {/* Action log */}
      <ActionLog entries={actionLog} onClear={onClearLog} />
    </div>
  )
}

// ── Guarded Workflow Card ──

interface GuardedWorkflowProps {
  branch: string | null
  isMain: boolean
  uncommitted: number
  confirming: boolean
  running: boolean
  onRequestConfirm: () => void
  onCancel: () => void
  onConfirm: () => void
}

// ── Merge Branch Workflow ──

function MergeBranchWorkflow({
  branch, isMain, uncommitted, confirming, running,
  onRequestConfirm, onCancel, onConfirm,
}: GuardedWorkflowProps) {
  const disabled = isMain || running
  const hasWarning = uncommitted > 0

  if (confirming) {
    return (
      <div
        className="rounded-lg border border-accent-cyan/30 bg-accent-cyan/5 p-3 space-y-3"
        data-testid="merge-confirm"
      >
        <div className="flex items-start gap-2.5">
          <GitMerge size={15} className="text-accent-cyan shrink-0 mt-0.5" />
          <div className="text-xs space-y-1.5">
            <p className="font-semibold text-text-primary">Merge branch into main</p>
            <div className="text-text-secondary space-y-0.5">
              <p>This will:</p>
              <ul className="list-none space-y-0.5 ml-1">
                <li className="flex items-center gap-1.5">
                  <ChevronRight size={10} className="text-text-tertiary shrink-0" />
                  Checkout <code className="text-accent-cyan font-mono text-[11px]">main</code> and pull latest
                </li>
                <li className="flex items-center gap-1.5">
                  <ChevronRight size={10} className="text-text-tertiary shrink-0" />
                  Merge <code className="text-accent-cyan font-mono text-[11px]">{branch}</code> into main (no-ff)
                </li>
                <li className="flex items-center gap-1.5">
                  <ChevronRight size={10} className="text-text-tertiary shrink-0" />
                  Push main to origin
                </li>
              </ul>
            </div>
            {hasWarning && (
              <p className="text-accent-amber">
                <AlertCircle size={11} className="inline mr-1" />
                You have {uncommitted} uncommitted change{uncommitted !== 1 ? 's' : ''}. The server will reject this if they are not stashed.
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 ml-6">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onConfirm() }}
            disabled={running}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all',
              'bg-accent-cyan/15 text-accent-cyan border border-accent-cyan/30',
              'hover:bg-accent-cyan/25 active:scale-[0.98]',
              running && 'opacity-60 cursor-not-allowed',
            )}
          >
            {running ? (
              <><Loader2 size={12} className="animate-spin" /> Merging…</>
            ) : (
              <><GitMerge size={12} /> Confirm merge</>
            )}
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onCancel() }}
            disabled={running}
            className="px-3 py-1.5 rounded-md text-xs text-text-tertiary hover:text-text-secondary transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onRequestConfirm() }}
      className={cn(
        'w-full flex items-center gap-3 px-3 py-3 rounded-lg border transition-all text-left',
        disabled
          ? 'border-border/20 bg-bg-tertiary/15 opacity-50 cursor-not-allowed'
          : 'border-accent-cyan/20 bg-bg-tertiary/30 hover:bg-bg-hover hover:border-accent-cyan/40 active:scale-[0.99]',
      )}
      data-testid="merge-trigger"
    >
      <div
        className={cn(
          'w-8 h-8 rounded-md flex items-center justify-center shrink-0',
          disabled ? 'bg-bg-tertiary' : 'bg-accent-cyan/10',
        )}
      >
        <GitMerge size={16} className={disabled ? 'text-text-tertiary' : 'text-accent-cyan'} />
      </div>
      <div className="flex-1 min-w-0">
        <span className={cn('text-xs font-semibold', disabled ? 'text-text-tertiary' : 'text-text-primary')}>
          Merge branch
        </span>
        <p className="text-[10px] text-text-tertiary mt-0.5 truncate">
          {isMain
            ? 'Not available on main'
            : `Merge ${branch} into main and push`}
        </p>
      </div>
      {!disabled && <ChevronRight size={14} className="text-text-tertiary shrink-0" />}
    </button>
  )
}

// ── GitHub Active Branches Section ──

interface GitHubBranchesSectionProps {
  branches: RemoteBranch[]
  currentBranch: string | null
  onDelete: (branch: string) => Promise<void>
}

/** Max number of recently-active branches to show by default (beyond PR / current). */
const RECENT_BRANCH_CAP = 3

function GitHubBranchesSection({ branches, currentBranch, onDelete }: GitHubBranchesSectionProps) {
  const [showAll, setShowAll] = useState(false)
  const [confirmBranch, setConfirmBranch] = useState<string | null>(null)
  const [deletingBranch, setDeletingBranch] = useState<string | null>(null)

  // Sort all branches by most-recent commit first (no date = end of list).
  const sorted = [...branches].sort((a, b) => {
    const da = a.lastCommitDate ? new Date(a.lastCommitDate).getTime() : 0
    const db = b.lastCommitDate ? new Date(b.lastCommitDate).getTime() : 0
    return db - da
  })

  // Active = open PR branches + current branch + most recently updated (capped).
  const prOrCurrent = new Set(
    sorted.filter(b => b.hasOpenPr || b.branch === currentBranch).map(b => b.branch),
  )
  const recentExtra = sorted
    .filter(b => !prOrCurrent.has(b.branch) && b.lastCommitDate && !b.mergedIntoMain)
    .slice(0, RECENT_BRANCH_CAP)
  const activeSet = new Set([...prOrCurrent, ...recentExtra.map(b => b.branch)])
  const activeBranches = sorted.filter(b => activeSet.has(b.branch))
  const displayed = showAll ? sorted : activeBranches
  const hiddenCount = sorted.length - activeBranches.length

  const handleDelete = async (branch: string) => {
    setDeletingBranch(branch)
    try {
      await onDelete(branch)
    } finally {
      setDeletingBranch(null)
      setConfirmBranch(null)
    }
  }

  return (
    <div>
      <div className="mb-2 px-0.5">
        <h4 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-widest">
          GitHub branches
        </h4>
        <p className="text-[10px] text-text-tertiary mt-0.5">Recent · PR · current</p>
      </div>
      <Section>
        {branches.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-6 px-3">
            <CheckCircle2 size={14} className="text-text-tertiary" />
            <p className="text-xs text-text-tertiary">No remote branches found</p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-border/15" data-testid="remote-branches-list">
              {displayed.map((b) => (
                <div key={b.branch}>
                  {confirmBranch === b.branch ? (
                    <div
                      className="px-3 py-2.5 bg-accent-red/5 space-y-2"
                      data-testid={`cleanup-confirm-${b.branch}`}
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle size={13} className="text-accent-red shrink-0 mt-0.5" />
                        <div className="text-xs space-y-1">
                          <p className="font-semibold text-text-primary">
                            Delete <code className="text-accent-cyan font-mono text-[11px]">{b.branch}</code> on GitHub?
                          </p>
                          <div className="text-text-secondary space-y-0.5">
                            <p className="flex items-center gap-1.5">
                              <ChevronRight size={10} className="text-text-tertiary shrink-0" />
                              Delete remote branch on origin
                            </p>
                            {b.local && (
                              <p className="flex items-center gap-1.5">
                                <ChevronRight size={10} className="text-text-tertiary shrink-0" />
                                Delete local branch
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 ml-5">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleDelete(b.branch) }}
                          disabled={deletingBranch === b.branch}
                          className={cn(
                            'flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all',
                            'bg-accent-red/15 text-accent-red border border-accent-red/30',
                            'hover:bg-accent-red/25 active:scale-[0.98]',
                            deletingBranch === b.branch && 'opacity-60 cursor-not-allowed',
                          )}
                        >
                          {deletingBranch === b.branch ? (
                            <><Loader2 size={11} className="animate-spin" /> Deleting…</>
                          ) : (
                            <><Trash2 size={11} /> Confirm delete</>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setConfirmBranch(null) }}
                          disabled={deletingBranch === b.branch}
                          className="px-2.5 py-1 rounded-md text-[11px] text-text-tertiary hover:text-text-secondary transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 text-xs px-3 py-2 hover:bg-bg-hover/30 transition-colors">
                      <GitBranch size={12} className="text-text-tertiary shrink-0" />
                      <span className="font-mono text-[11px] text-text-primary flex-1 truncate">{b.branch}</span>
                      {b.lastCommitAge && (
                        <span className="text-[10px] text-text-tertiary shrink-0">{b.lastCommitAge}</span>
                      )}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge variant="default">GitHub</Badge>
                        {b.local && <Badge variant="default">local</Badge>}
                        {b.hasOpenPr && (
                          <Badge variant="green" dot>PR #{b.prNumber}</Badge>
                        )}
                        {b.branch === currentBranch && <Badge variant="cyan">current</Badge>}
                        {!b.hasOpenPr && b.branch !== currentBranch && activeSet.has(b.branch) && !b.mergedIntoMain && (
                          <Badge variant="default">recent</Badge>
                        )}
                        {b.mergedIntoMain && <Badge variant="default">merged</Badge>}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setConfirmBranch(b.branch) }}
                        disabled={deletingBranch !== null}
                        className={cn(
                          'p-1.5 rounded-md transition-all shrink-0',
                          'text-text-tertiary hover:text-accent-red hover:bg-accent-red/10',
                          deletingBranch !== null && 'opacity-40 cursor-not-allowed',
                        )}
                        data-testid={`cleanup-delete-${b.branch}`}
                        title={`Delete ${b.branch} on GitHub`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {hiddenCount > 0 && (
              <div className="px-3 py-2 border-t border-border/20">
                <button
                  type="button"
                  onClick={() => setShowAll(prev => !prev)}
                  className="flex items-center gap-1.5 text-[11px] text-text-tertiary hover:text-text-secondary transition-colors"
                  data-testid="remote-branches-toggle"
                >
                  {showAll ? <EyeOff size={11} /> : <Eye size={11} />}
                  {showAll ? 'Show active only' : `Show all ${sorted.length} GitHub branches`}
                </button>
              </div>
            )}
          </>
        )}
      </Section>
    </div>
  )
}

// ── Action Log ──

function ActionLog({ entries, onClear }: { entries: GitActionResult[]; onClear: () => void }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-0.5">
        <h4 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-widest flex items-center gap-1.5">
          <Terminal size={11} /> Action log
        </h4>
        {entries.length > 0 && (
          <button
            onClick={onClear}
            className="text-[10px] text-text-tertiary hover:text-text-secondary transition-colors"
          >
            Clear
          </button>
        )}
      </div>
      <div
        className="rounded-lg border border-border/40 bg-bg-primary/60"
        style={{ boxShadow: 'inset 0 1px 4px rgba(0,0,0,0.2)' }}
      >
        <div className="max-h-[180px] overflow-auto font-mono text-[11px] leading-relaxed">
          {entries.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-text-tertiary">
              <Circle size={12} />
              <span>No actions run yet</span>
            </div>
          ) : (
            <div className="divide-y divide-border/10">
              {entries.map((entry, i) => (
                <div key={i} className={cn(
                  'px-3 py-2 flex items-start gap-2',
                  entry.ok ? 'text-text-primary' : 'text-accent-red'
                )}>
                  {entry.ok
                    ? <CheckCircle2 size={12} className="text-accent-green shrink-0 mt-0.5" />
                    : <AlertCircle size={12} className="text-accent-red shrink-0 mt-0.5" />
                  }
                  <div className="min-w-0">
                    <span className="text-accent-cyan/60">[{entry.action}]</span>{' '}
                    <span className="break-all">{entry.ok ? entry.output : entry.error}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Action Button ──

function ActionButton({ icon: Icon, label, desc, onClick, accent }: {
  icon: React.ElementType
  label: string
  desc: string
  onClick: () => void
  accent?: 'cyan' | 'green'
}) {
  const accentBorder = accent === 'cyan' ? 'border-accent-cyan/25' : accent === 'green' ? 'border-accent-green/25' : 'border-border/40'
  const accentIcon = accent === 'cyan' ? 'text-accent-cyan' : accent === 'green' ? 'text-accent-green' : 'text-text-tertiary'
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick() }}
      className={cn(
        'flex flex-col items-center gap-1 px-3 py-2.5 rounded-lg border bg-bg-tertiary/30',
        'text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all',
        'hover:shadow-sm active:scale-[0.98]',
        accentBorder,
      )}
    >
      <Icon size={16} className={accentIcon} />
      <span className="text-xs font-medium">{label}</span>
      <span className="text-[10px] text-text-tertiary">{desc}</span>
    </button>
  )
}
