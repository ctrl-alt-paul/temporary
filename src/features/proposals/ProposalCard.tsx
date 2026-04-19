import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  BarChart3,
  Globe,
  Ruler,
  BrainCircuit,
  Check,
  Search,
  Archive,
  X,
  ChevronDown,
  MessageSquare,
  RotateCcw,
} from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { TargetProjectBadge } from './TargetProjectBadge'
import { ValidationChip } from './ValidationChip'
import { MergeDetectorBadge } from './MergeDetectorBadge'
import type {
  Proposal,
  ProposalType,
  SignalStrength,
  Recommendation,
} from '@/services/ProposalService'
import {
  TYPE_LABELS,
  SIGNAL_LABELS,
  RECOMMENDATION_LABELS,
  parseEvidence,
  formatModelName,
} from '@/services/ProposalService'

const EFFORT_ABBREV: Record<string, string> = {
  small: 'S',
  medium: 'M',
  large: 'L',
}

// ─── Styling Maps ──────────────────────────────────────────────────────────

const signalBorder: Record<SignalStrength, string> = {
  strong: 'border-l-4 border-l-accent-green shadow-glow-cyan',
  moderate: 'border-l-4 border-l-accent-amber',
  weak: 'border-l-4 border-l-border',
}

const signalBadgeVariant: Record<SignalStrength, 'green' | 'amber' | 'default'> = {
  strong: 'green',
  moderate: 'amber',
  weak: 'default',
}

const typeBadgeVariant: Record<ProposalType, 'cyan' | 'magenta' | 'purple' | 'green' | 'amber' | 'default'> = {
  new_product: 'cyan',
  market_gap: 'magenta',
  feature: 'purple',
  improvement: 'green',
  project_enhancement: 'purple',
  project_issue: 'amber',
  ps_improvement: 'amber',
  research: 'cyan',
  refactor: 'default',
}

const recStyle: Record<Recommendation, { variant: string; className: string }> = {
  explore: { variant: 'cyan', className: '' },
  build: { variant: 'green', className: 'shadow-glow-green' },
  watch: { variant: 'amber', className: '' },
  skip: { variant: 'default', className: '' },
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
  })
}

// ─── Component ─────────────────────────────────────────────────────────────

interface ProposalCardProps {
  proposal: Proposal
  onApprove: (id: string, route: 'ideas_lab' | 'project_chat', notes?: string) => void
  onReject: (id: string) => void
  onShelve: (id: string) => void
  onSelect: (proposal: Proposal) => void
  onCompareMerge?: (primary: { id: string; title: string }, other: { id: string; title: string }) => void
  onReopen?: (id: string) => void
  isActioning?: boolean
}

export function ProposalCard({
  proposal,
  onApprove,
  onReject,
  onShelve,
  onSelect,
  onCompareMerge,
  onReopen,
  isActioning,
}: ProposalCardProps) {
  const navigate = useNavigate()
  const [approveOpen, setApproveOpen] = useState(false)
  const isPending = proposal.status === 'pending'
  const isNewOrGap = proposal.type === 'new_product' || proposal.type === 'market_gap'
  const evidenceCount = parseEvidence(proposal.evidence_json).length

  return (
    <motion.div
      className={cn(
        'rounded-xl border border-border bg-bg-secondary p-4 transition-all duration-150',
        'hover:translate-y-[-2px] hover:border-border/80 hover:brightness-105 cursor-pointer',
        signalBorder[proposal.signal_strength]
      )}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      onClick={() => onSelect(proposal)}
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <Badge variant={signalBadgeVariant[proposal.signal_strength]} dot>
            {SIGNAL_LABELS[proposal.signal_strength]}
          </Badge>
          <h3 className="text-base font-semibold text-text-primary truncate">
            {proposal.title}
          </h3>
          {proposal.target_project_id && (
            <TargetProjectBadge targetProjectId={proposal.target_project_id} />
          )}
          {onCompareMerge && (
            <MergeDetectorBadge
              proposal={proposal}
              onOpenCompare={(otherId, otherTitle) =>
                onCompareMerge(
                  { id: proposal.id, title: proposal.title },
                  { id: otherId, title: otherTitle },
                )
              }
            />
          )}
        </div>
        <Badge variant={typeBadgeVariant[proposal.type]}>
          {TYPE_LABELS[proposal.type]}
        </Badge>
      </div>

      {/* Summary */}
      <p className="text-sm text-text-secondary line-clamp-3 mb-3">
        {proposal.summary}
      </p>

      {/* Stats row */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-text-tertiary mb-3">
        <span className="flex items-center gap-1">
          <BarChart3 size={12} />
          {evidenceCount} signal{evidenceCount !== 1 ? 's' : ''}
        </span>
        <span className="flex items-center gap-1">
          {proposal.source?.includes('dex') ? (
            <><BrainCircuit size={12} className="text-accent-cyan" /><span className="text-accent-cyan font-medium">Filed by Dex</span></>
          ) : proposal.source?.includes('scan') ? (
            <><Search size={12} />{proposal.source}</>
          ) : (
            <><Globe size={12} />{proposal.source || 'manual'}</>
          )}
        </span>
        {proposal.estimated_effort && (
          <span className="flex items-center gap-1">
            <Ruler size={12} />
            Effort: {EFFORT_ABBREV[proposal.estimated_effort] ?? proposal.estimated_effort}
          </span>
        )}
        {proposal.recommendation && (
          <Badge
            variant={recStyle[proposal.recommendation].variant as 'cyan' | 'green' | 'amber' | 'default'}
            className={recStyle[proposal.recommendation].className}
          >
            <BrainCircuit size={10} />
            {RECOMMENDATION_LABELS[proposal.recommendation]}
          </Badge>
        )}
        {proposal.model_used && (
          <span className="flex items-center gap-1 text-text-tertiary">
            <BrainCircuit size={10} />
            {formatModelName(proposal.model_used)}
          </span>
        )}
      </div>

      {/* Actions + date */}
      <div
        className="flex items-center justify-between gap-2 pt-2 border-t border-border/60"
        onClick={(e) => e.stopPropagation()}
      >
        {isPending ? (
          <div className="flex items-center gap-2">
            {/* Approve button with optional dropdown */}
            <div className="relative">
              {isNewOrGap ? (
                <>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={isActioning}
                    onClick={() => setApproveOpen((o) => !o)}
                    className="gap-1"
                  >
                    <Check size={14} />
                    Approve
                    <ChevronDown size={12} />
                  </Button>
                  {approveOpen && (
                    <div className="absolute left-0 top-full mt-1 z-20 rounded-lg border border-border bg-bg-tertiary shadow-lg py-1 min-w-[160px]">
                      <button
                        className="w-full text-left px-3 py-2 text-sm text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
                        onClick={() => {
                          onApprove(proposal.id, 'ideas_lab')
                          setApproveOpen(false)
                        }}
                      >
                        → Ideas Lab
                      </button>
                      <button
                        className="w-full text-left px-3 py-2 text-sm text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
                        onClick={() => {
                          onApprove(proposal.id, 'project_chat')
                          setApproveOpen(false)
                        }}
                      >
                        → Project Chat
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={isActioning}
                  onClick={() => onApprove(proposal.id, 'project_chat')}
                  className="gap-1"
                >
                  <Check size={14} />
                  → Project Chat
                </Button>
              )}
            </div>

            <ValidationChip
              validationId={proposal.validation_id}
              onValidate={() => onSelect(proposal)}
            />

            <Button
              size="sm"
              variant="ghost"
              disabled={isActioning}
              onClick={() => onShelve(proposal.id)}
            >
              <Archive size={14} />
            </Button>

            <Button
              size="sm"
              variant="ghost"
              disabled={isActioning}
              onClick={() => onReject(proposal.id)}
              className="text-accent-red hover:text-accent-red"
            >
              <X size={14} />
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant={proposal.status === 'approved' ? 'green' : proposal.status === 'shelved' ? 'amber' : 'default'}>
              {proposal.status}
            </Badge>
            {/* Approved to project_chat → deep-link back to the dedicated
                session that received the welcome message. Only render when
                the chat_session_id was captured (approvals shipped after
                slice 5.6). */}
            {proposal.status === 'approved' && proposal.chat_session_id && proposal.target_project_id && (
              <Button
                size="sm"
                variant="secondary"
                disabled={isActioning}
                onClick={() => navigate(`/projects/${proposal.target_project_id}/chat?session=${proposal.chat_session_id}`)}
                className="gap-1"
              >
                <MessageSquare size={14} />
                Open chat
              </Button>
            )}
            {/* Revert non-pending back to pending. Used when CEO decides the
                approve / reject / shelve was premature. */}
            {onReopen && proposal.status !== 'pending' && (
              <Button
                size="sm"
                variant="ghost"
                disabled={isActioning}
                onClick={() => onReopen(proposal.id)}
                className="gap-1"
                title="Move back to pending"
              >
                <RotateCcw size={14} />
                Reopen
              </Button>
            )}
          </div>
        )}

        <span className="text-xs text-text-tertiary ml-auto">
          {formatDate(proposal.created_at)}
        </span>
      </div>
    </motion.div>
  )
}
