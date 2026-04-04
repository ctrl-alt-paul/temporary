import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X,
  Check,
  Archive,
  Search,
  BrainCircuit,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Globe,
  Calendar,
  Ruler,
  Loader2,
} from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { cn } from '@/lib/utils'
import type { Proposal, EvidenceItem, AnalysisData } from '@/services/ProposalService'
import {
  TYPE_LABELS,
  SIGNAL_LABELS,
  RECOMMENDATION_LABELS,
  EFFORT_LABELS,
  parseEvidence,
  parseAnalysis,
} from '@/services/ProposalService'
import { ValidationReport } from './ValidationReport'
import {
  getReport,
  getReportForProposal,
  triggerForProposal,
  parseReportData,
} from '@/services/MarketValidationService'
import type { ValidationReport as ValidationReportType } from '@/services/MarketValidationService'

// ─── Sub-components ────────────────────────────────────────────────────────

function Accordion({
  title,
  icon,
  children,
  defaultOpen = false,
}: {
  title: string
  icon?: React.ReactNode
  children: React.ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border border-border/60 rounded-lg overflow-hidden">
      <button
        className="w-full flex items-center gap-2 px-4 py-3 text-sm font-medium text-text-primary hover:bg-bg-tertiary/50 transition-colors"
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <span className="flex-1 text-left">{title}</span>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 text-sm text-text-secondary">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function EvidenceSection({ evidence, signalStrength }: { evidence: EvidenceItem[]; signalStrength?: string }) {
  const [showAll, setShowAll] = useState(false)
  const visible = showAll ? evidence : evidence.slice(0, 3)
  const remaining = evidence.length - 3
  const isStrong = signalStrength === 'strong'

  return (
    <div className={cn(
      'space-y-2 rounded-lg p-3',
      isStrong && 'border border-accent-green/20 bg-accent-green/[0.03] shadow-[inset_0_1px_20px_rgba(0,255,136,0.04)]'
    )}>
      {visible.map((item, i) => (
        <div key={i} className="rounded-lg bg-bg-primary/40 border border-border/40 p-3">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-text-primary">{item.title || 'Evidence'}</span>
            {item.url && (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-cyan hover:underline flex items-center gap-1.5 text-xs"
                onClick={(e) => e.stopPropagation()}
              >
                <ExternalLink size={11} />
                {item.url}
              </a>
            )}
          </div>
          {item.source && <div className="text-xs text-text-tertiary mt-1.5">Source: {item.source}</div>}
          {item.relevance && <div className="text-xs text-text-secondary mt-1">{item.relevance}</div>}
          {item.date && <div className="text-xs text-text-tertiary mt-1">{item.date}</div>}
        </div>
      ))}
      {!showAll && remaining > 0 && (
        <button
          className="text-xs text-accent-cyan hover:underline"
          onClick={() => setShowAll(true)}
        >
          +{remaining} more
        </button>
      )}
    </div>
  )
}

function AnalysisSection({ analysis }: { analysis: AnalysisData }) {
  return (
    <div className="space-y-2">
      {analysis.target_users && (
        <Accordion title="Target Users" defaultOpen>
          <p>{analysis.target_users}</p>
        </Accordion>
      )}
      {analysis.existing_solutions && analysis.existing_solutions.length > 0 && (
        <Accordion title="Existing Solutions">
          <ul className="list-disc list-inside space-y-1">
            {analysis.existing_solutions.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </Accordion>
      )}
      {analysis.gap && (
        <Accordion title="The Gap">
          <p>{analysis.gap}</p>
        </Accordion>
      )}
      {analysis.monetisation_angle && (
        <Accordion title="Monetisation">
          <p>{analysis.monetisation_angle}</p>
        </Accordion>
      )}
      {analysis.risks && analysis.risks.length > 0 && (
        <Accordion title="Risks" icon={<AlertTriangle size={14} className="text-accent-amber" />}>
          <ul className="space-y-1">
            {analysis.risks.map((r, i) => (
              <li key={i} className="flex items-start gap-2">
                <AlertTriangle size={12} className="text-accent-amber mt-0.5 flex-shrink-0" />
                {r}
              </li>
            ))}
          </ul>
        </Accordion>
      )}
      {analysis.suggested_features && analysis.suggested_features.length > 0 && (
        <Accordion title="Suggested Features">
          <ul className="list-disc list-inside space-y-1">
            {analysis.suggested_features.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </Accordion>
      )}
    </div>
  )
}

// ─── Main Component ────────────────────────────────────────────────────────

interface ProposalDetailProps {
  proposal: Proposal
  onClose: () => void
  onApprove: (id: string, route: 'ideas_lab' | 'project_chat', notes?: string) => void
  onReject: (id: string) => void
  onShelve: (id: string) => void
  isActioning?: boolean
}

export function ProposalDetail({
  proposal,
  onClose,
  onApprove,
  onReject,
  onShelve,
  isActioning,
}: ProposalDetailProps) {
  const evidence = parseEvidence(proposal.evidence_json)
  const analysis = parseAnalysis(proposal.analysis_json)
  const isPending = proposal.status === 'pending'
  const isNewOrGap = proposal.type === 'new_product' || proposal.type === 'market_gap'

  // ─── Validation State ──────────────────────────────────────────────────
  const [validationReport, setValidationReport] = useState<ValidationReportType | null>(null)
  const [validating, setValidating] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [validationModel, setValidationModel] = useState<string | null>(null)

  const loadReport = useCallback(async (reportId: string) => {
    try {
      const report = await getReport(reportId)
      setValidationReport(report)
      if (report.status === 'running') {
        setTimeout(() => loadReport(reportId), 3000)
      }
    } catch { /* report may not exist yet */ }
  }, [])

  // Load validation report: check proposal.validation_id first, then query by proposal ID
  useEffect(() => {
    if (proposal.validation_id) {
      loadReport(proposal.validation_id)
    } else {
      // validation_id may not be set yet (stale cache) — query directly by proposal ID
      getReportForProposal(proposal.id).then(report => {
        if (report) {
          setValidationReport(report)
          if (report.status === 'running') loadReport(report.id)
        }
      }).catch(() => {})
    }
  }, [proposal.id, proposal.validation_id, loadReport])

  const handleValidate = async () => {
    setValidating(true)
    setValidationError(null)
    try {
      const { report_id } = await triggerForProposal(proposal.id, 'standard', validationModel)
      loadReport(report_id)
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Validation failed')
    } finally {
      setValidating(false)
    }
  }

  const reportData = validationReport ? parseReportData(validationReport) : null

  const signalVariant = proposal.signal_strength === 'strong' ? 'green' as const
    : proposal.signal_strength === 'moderate' ? 'amber' as const
    : 'default' as const

  const typeVariant = proposal.type === 'new_product' ? 'cyan' as const
    : proposal.type === 'market_gap' ? 'magenta' as const
    : proposal.type === 'feature' ? 'purple' as const
    : 'green' as const

  return (
    <>
      {/* Backdrop */}
      <motion.div
        className="fixed inset-0 bg-black/60 z-40"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />

      {/* Panel */}
      <motion.div
        className="fixed inset-0 sm:inset-y-0 sm:left-auto sm:right-0 z-50 w-full sm:max-w-xl bg-bg-primary sm:border-l border-border flex flex-col overflow-hidden"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
      >
        {/* Header */}
        <div className="flex-shrink-0 px-6 py-4 border-b border-border">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-2">
                <Badge variant={signalVariant} dot>
                  {SIGNAL_LABELS[proposal.signal_strength]}
                </Badge>
                <Badge variant={typeVariant}>
                  {TYPE_LABELS[proposal.type]}
                </Badge>
              </div>
              <h2 className="text-lg font-semibold text-text-primary">{proposal.title}</h2>
              <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-text-tertiary">
                <span className="flex items-center gap-1">
                  <Globe size={12} />
                  {proposal.source}
                </span>
                <span className="flex items-center gap-1">
                  <Calendar size={12} />
                  {new Date(proposal.created_at).toLocaleDateString('en-AU', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
                {proposal.estimated_effort && (
                  <span className="flex items-center gap-1">
                    <Ruler size={12} />
                    {EFFORT_LABELS[proposal.estimated_effort]}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Summary */}
          <section>
            <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">Summary</h3>
            <div className="border-l-[3px] border-l-accent-cyan pl-4 text-sm text-text-secondary leading-relaxed">
              {proposal.summary}
            </div>
          </section>

          {/* Evidence */}
          {evidence.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">
                Evidence ({evidence.length} signal{evidence.length !== 1 ? 's' : ''})
              </h3>
              <EvidenceSection evidence={evidence} signalStrength={proposal.signal_strength} />
            </section>
          )}

          {/* Analysis */}
          {analysis && (
            <section>
              <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">Analysis</h3>
              <AnalysisSection analysis={analysis} />
            </section>
          )}

          {/* Dex's Take */}
          {proposal.recommendation && (
            <section>
              <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">
                Dex&apos;s Take
              </h3>
              <div className="rounded-lg bg-bg-secondary border border-border border-l-[3px] border-l-accent-cyan p-4">
                <div className="flex items-center gap-2 mb-2">
                  <BrainCircuit size={16} className="text-accent-cyan" />
                  <Badge
                    variant={
                      proposal.recommendation === 'build' ? 'green'
                        : proposal.recommendation === 'explore' ? 'cyan'
                        : proposal.recommendation === 'watch' ? 'amber'
                        : 'default'
                    }
                  >
                    {RECOMMENDATION_LABELS[proposal.recommendation]}
                  </Badge>
                </div>
                {proposal.recommendation_rationale && (
                  <p className="text-sm text-text-secondary leading-relaxed">
                    {proposal.recommendation_rationale}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Validation Report */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider">
                Market Validation
              </h3>
              {isPending && !validationReport && (
                <div className="flex flex-wrap items-center gap-2">
                  <ModelSelector value={validationModel} onChange={setValidationModel} className="w-full sm:w-40" />
                  <Button size="sm" variant="secondary" onClick={handleValidate} disabled={validating} className="w-full sm:w-auto min-h-[44px] sm:min-h-0">
                    {validating ? <Loader2 size={14} className="animate-spin mr-1" /> : <Search size={14} className="mr-1" />}
                    Validate
                  </Button>
                </div>
              )}
            </div>
            {validationError && (
              <p className="text-xs text-accent-red mb-2">{validationError}</p>
            )}
            {validationReport?.status === 'running' && (
              <div className="rounded-lg bg-bg-secondary border border-border p-4 flex items-center gap-2 text-sm text-text-tertiary">
                <Loader2 size={14} className="animate-spin text-accent-cyan" />
                Validation running — analysing market data...
              </div>
            )}
            {validationReport?.status === 'failed' && (
              <div className="rounded-lg bg-accent-red/5 border border-accent-red/20 p-4 text-sm text-text-secondary">
                Validation failed. You can try again.
                <Button size="sm" variant="secondary" className="ml-2" onClick={handleValidate} disabled={validating}>
                  Retry
                </Button>
              </div>
            )}
            {reportData && validationReport?.status === 'completed' && validationReport.recommendation && validationReport.confidence && (
              <ValidationReport
                report={reportData}
                recommendation={validationReport.recommendation}
                confidence={validationReport.confidence}
                costUsd={validationReport.cost_usd}
                completedAt={validationReport.completed_at}
              />
            )}
          </section>

          {/* CEO Notes */}
          {proposal.ceo_notes && (
            <section>
              <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">Notes</h3>
              <div className="rounded-lg bg-bg-tertiary/50 border border-border p-3 text-sm text-text-secondary">
                {proposal.ceo_notes}
              </div>
            </section>
          )}
        </div>

        {/* Sticky action bar */}
        {isPending && (
          <div className="flex-shrink-0 px-4 sm:px-6 py-4 border-t border-border bg-bg-secondary/80 backdrop-blur-sm pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex flex-wrap items-center gap-2">
              {isNewOrGap ? (
                <>
                  <Button
                    size="sm"
                    disabled={isActioning}
                    onClick={() => onApprove(proposal.id, 'ideas_lab')}
                    className="gap-1 min-h-[44px] flex-1 sm:flex-none"
                  >
                    <Check size={14} />
                    → Ideas Lab
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={isActioning}
                    onClick={() => onApprove(proposal.id, 'project_chat')}
                    className="gap-1 min-h-[44px] flex-1 sm:flex-none"
                  >
                    <Check size={14} />
                    → Project Chat
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={isActioning}
                  onClick={() => onApprove(proposal.id, 'project_chat')}
                  className="gap-1 min-h-[44px] flex-1 sm:flex-none"
                >
                  <Check size={14} />
                  → Project Chat
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={isActioning} onClick={() => onShelve(proposal.id)} className="min-h-[44px]">
                <Archive size={14} />
                Shelve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={isActioning}
                onClick={() => onReject(proposal.id)}
                className={cn('sm:ml-auto min-h-[44px] text-accent-red hover:text-accent-red')}
              >
                <X size={14} />
                Reject
              </Button>
            </div>
          </div>
        )}
      </motion.div>
    </>
  )
}
