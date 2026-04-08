/**
 * Git branch indicator chip for the status bar.
 * Desktop: full branch · +N with optional behind/dirty warnings.
 * Wide mobile (500-768px): shortened branch · +N.
 * Narrow mobile (<500px): hidden by parent layout.
 * @module features/status-bar/GitBranchChip
 */
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'
import type { GitStatus } from '@/types/devops'
import { shortenBranch } from './utils'

interface GitBranchChipProps {
  git: GitStatus
  compact?: boolean
  onClick?: (e: React.MouseEvent) => void
}

export function GitBranchChip({ git, compact = false, onClick }: GitBranchChipProps) {
  if (!git.branch) return null

  const branchLabel = compact ? shortenBranch(git.branch) : git.branch
  const showBehind = git.behindBy > 0
  const showDirty = git.uncommitted > 0

  const tooltipParts = [
    `${git.branch} — ahead of origin/main: ${git.aheadBy}, behind: ${git.behindBy}, uncommitted: ${git.uncommitted}`,
    git.upstreamDiverged ? 'Out of sync with remote branch' : null,
    git.branchPR ? `PR #${git.branchPR.number}: ${git.branchPR.title}` : null,
  ].filter(Boolean).join('\n')

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') onClick(e as any) } : undefined}
      className={cn(
        'rounded-lg border border-border/40 bg-bg-tertiary/40 px-2 py-1 flex items-center gap-1.5 flex-shrink-0',
        compact ? 'max-w-[200px]' : 'max-w-none',
        onClick && 'cursor-pointer hover:bg-bg-hover/60 transition-colors'
      )}
      title={tooltipParts}
    >
      <svg
        className="w-3 h-3 flex-shrink-0 text-text-tertiary"
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.5 2.5 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z" />
      </svg>

      <span
        className={cn(
          'text-[10px] font-semibold text-text-secondary whitespace-nowrap',
          compact && 'overflow-hidden text-ellipsis'
        )}
      >
        {branchLabel}
      </span>

      <span className="text-text-tertiary text-[10px] whitespace-nowrap">·</span>
      <span
        className={cn(
          'text-[10px] font-bold tabular-nums whitespace-nowrap',
          git.aheadBy > 0 ? 'text-accent-cyan' : 'text-text-tertiary'
        )}
        style={git.aheadBy > 0 ? { textShadow: tokens.glow.textCyan } : undefined}
      >
        +{git.aheadBy}
      </span>

      {showBehind && (
        <span className="text-[10px] font-bold tabular-nums whitespace-nowrap text-accent-amber">
          -{git.behindBy}
        </span>
      )}

      {git.upstreamDiverged && (
        <span
          className="h-1.5 w-1.5 rounded-full flex-shrink-0 bg-accent-purple"
          style={{ boxShadow: tokens.glow.purple }}
          title="Out of sync with remote branch"
        />
      )}

      {showDirty && (
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full flex-shrink-0',
            git.uncommitted > 5 ? 'bg-accent-amber' : 'bg-accent-yellow'
          )}
          title={`${git.uncommitted} uncommitted`}
        />
      )}

      {git.branchPR && (
        <span
          className="text-[10px] font-bold text-accent-green whitespace-nowrap"
          style={{ textShadow: tokens.glow.textGreen }}
          title={`PR #${git.branchPR.number}: ${git.branchPR.title}`}
        >
          PR
        </span>
      )}
    </div>
  )
}
