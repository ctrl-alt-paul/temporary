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
import { pickMergeBadgeMatch } from '@/services/ProposalService'

interface Props {
  proposal: Proposal
  onOpenCompare: (otherId: string, otherTitle: string) => void
  className?: string
}

export function MergeDetectorBadge({ proposal, onOpenCompare, className }: Props) {
  const queryClient = useQueryClient()

  // Resolve the top similar match that is still open. Logic lives in the
  // shared pickMergeBadgeMatch helper (unit tested); the hook just
  // provides the per-id status lookup from react-query cache.
  const match = useMemo(() => {
    const allProposals = queryClient.getQueryData<Proposal[]>(['proposals']) || []
    const statusById = (id: string) => allProposals.find(p => p.id === id)?.status
    const top = pickMergeBadgeMatch(proposal.similar_to_json, statusById)
    if (!top) return null
    // Prefer the live title from the cached list over the one embedded in similar_to_json.
    const other = allProposals.find(p => p.id === top.id)
    return other ? { ...top, title: other.title } : top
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
