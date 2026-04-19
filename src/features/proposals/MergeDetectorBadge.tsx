/**
 * Merge detector badge — subtle warning when similar_to_json contains a
 * match above the render threshold AND that match is still open (pending
 * or approved). Click → opens the compare view.
 *
 * Similarity cache threshold is 0.2 (proposalSimilarityService);
 * render-time threshold here is 0.5 to avoid noisy near-misses.
 *
 * Slice 05.6 §5e (§10 §6.4).
 */
import { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import type { Proposal } from '@/services/ProposalService'
import { parseSimilarity } from '@/services/ProposalService'

const RENDER_THRESHOLD = 0.5

interface Props {
  proposal: Proposal
  onOpenCompare: (otherId: string, otherTitle: string) => void
  className?: string
}

export function MergeDetectorBadge({ proposal, onOpenCompare, className }: Props) {
  const queryClient = useQueryClient()

  // Resolve the top similar match that is still open.
  const match = useMemo(() => {
    const matches = parseSimilarity(proposal.similar_to_json)
      .filter(m => m.score >= RENDER_THRESHOLD)
    if (matches.length === 0) return null

    // Read the cached proposals list (populated by ProposalsPage) to check status.
    const allProposals = queryClient.getQueryData<Proposal[]>(['proposals']) || []
    for (const m of matches) {
      const other = allProposals.find(p => p.id === m.id)
      if (other && (other.status === 'pending' || other.status === 'approved')) {
        return { ...m, title: other.title } // prefer live title over cached
      }
    }
    return null
  }, [proposal.similar_to_json, queryClient])

  if (!match) return null

  const truncated = match.title.length > 40 ? match.title.slice(0, 40) + '…' : match.title

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onOpenCompare(match.id, match.title)
      }}
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium',
        'border border-accent-amber/40 text-accent-amber bg-accent-amber/[0.08]',
        'hover:bg-accent-amber/[0.18] transition-colors',
        className,
      )}
      title={`Possible duplicate (similarity ${(match.score * 100).toFixed(0)}%) — click to compare`}
    >
      <AlertTriangle size={11} />
      <span className="truncate max-w-[220px]">Possible dup: {truncated}</span>
    </button>
  )
}
