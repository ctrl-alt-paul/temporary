/**
 * Side-by-side compare view for two similar proposals. Opens when the
 * MergeDetectorBadge is clicked; offers a single Merge action that collapses
 * the "other" proposal into the primary (the one the badge sat on).
 *
 * Primary = proposal whose card was clicked (usually the one with more
 * evidence). Other = the similar match from similar_to_json.
 *
 * Slice 05.6 §5e (§10 §6.4).
 */
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { X, GitMerge } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import {
  getProposal,
  mergeProposals,
  TYPE_LABELS,
  SIGNAL_LABELS,
  SOURCE_LABELS,
} from '@/services/ProposalService'

interface Props {
  primary: { id: string; title: string }
  other: { id: string; title: string }
  onClose: () => void
}

export function ProposalCompareView({ primary, other, onClose }: Props) {
  const queryClient = useQueryClient()

  const primaryQuery = useQuery({
    queryKey: ['proposal', primary.id],
    queryFn: () => getProposal(primary.id),
  })
  const otherQuery = useQuery({
    queryKey: ['proposal', other.id],
    queryFn: () => getProposal(other.id),
  })

  const mergeMut = useMutation({
    mutationFn: () => mergeProposals(primary.id, other.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposals'] })
      onClose()
    },
  })

  return (
    <>
      <motion.div
        className="fixed inset-0 bg-black/60 z-40"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        className="fixed inset-x-0 bottom-0 sm:inset-4 sm:rounded-xl z-50 bg-bg-primary border border-border shadow-2xl flex flex-col overflow-hidden"
        initial={{ y: '100%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0 }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div>
            <h3 className="text-sm font-semibold text-text-primary">Compare similar proposals</h3>
            <p className="text-xs text-text-tertiary mt-0.5">
              Merge collapses the right-side proposal into the left. Evidence combines; the right's status becomes `merged`.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-4 p-5">
          <CompareColumn label="Primary (kept)" query={primaryQuery} />
          <CompareColumn label="Other (merged in)" query={otherQuery} />
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border bg-bg-secondary/80">
          {mergeMut.isError && (
            <span className="text-xs text-accent-red mr-auto">
              Merge failed: {(mergeMut.error as Error)?.message ?? 'unknown error'}
            </span>
          )}
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => mergeMut.mutate()}
            disabled={mergeMut.isPending || !primaryQuery.data || !otherQuery.data}
            className="gap-1"
          >
            <GitMerge size={14} />
            {mergeMut.isPending ? 'Merging…' : 'Merge'}
          </Button>
        </div>
      </motion.div>
    </>
  )
}

function CompareColumn({
  label, query,
}: {
  label: string
  query: ReturnType<typeof useQuery<ReturnType<typeof getProposal> extends Promise<infer R> ? R : never>>
}) {
  if (query.isLoading) return <div className="text-xs text-text-tertiary">Loading…</div>
  if (query.isError || !query.data) return <div className="text-xs text-accent-red">Failed to load</div>
  const p = query.data

  return (
    <div className="rounded-lg border border-border bg-bg-secondary p-4 space-y-2 overflow-hidden">
      <p className="text-[10px] uppercase tracking-wider text-text-tertiary">{label}</p>
      <h4 className="text-sm font-semibold text-text-primary break-words">{p.title}</h4>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="default" className="text-[10px]">{TYPE_LABELS[p.type] ?? p.type}</Badge>
        <Badge variant="default" className="text-[10px]">{SIGNAL_LABELS[p.signal_strength]}</Badge>
        <Badge variant="default" className="text-[10px]">
          {SOURCE_LABELS[p.source] ?? p.source}
        </Badge>
      </div>
      <p className="text-xs text-text-secondary leading-relaxed line-clamp-6">{p.summary}</p>
      {p.recommendation_rationale && (
        <p className="text-xs text-text-tertiary leading-relaxed">
          <span className="uppercase tracking-wider text-[10px] mr-1">Rationale:</span>
          {p.recommendation_rationale}
        </p>
      )}
      <p className="text-[10px] text-text-tertiary">
        Status: <code>{p.status}</code> · Created: {new Date(p.created_at).toLocaleDateString('en-AU')}
      </p>
    </div>
  )
}
