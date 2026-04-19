import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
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
  MessageSquare,
} from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { cn } from '@/lib/utils'
import type { Proposal, EvidenceItem, AnalysisData } from '@/services/ProposalService'
import * as dexHq from '@/services/DexHqService'
import { TargetProjectBadge } from './TargetProjectBadge'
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
  getReportsForProposal,
  triggerForProposal,
  parseReportData,
} from '@/services/MarketValidationService'
import type { ValidationReport as ValidationReportType, ValidationDepth } from '@/services/MarketValidationService'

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

function EvidenceSection({
  evidence, signalStrength, source,
}: {
  evidence: EvidenceItem[]
  signalStrength?: string
  source?: string
}) {
  const [showAll, setShowAll] = useState(false)
  const visible = showAll ? evidence : evidence.slice(0, 3)
  const remaining = evidence.length - 3
  const isStrong = signalStrength === 'strong'

  // Source-aware renderer dispatch (§10 §6.6).
  // Review / audit / research proposals carry {kind, value, note?} items;
  // scan proposals carry {url, title, source, relevance, date}.
  const renderer = source === 'dex_project_review' ? 'review'
    : source === 'dex_ps_audit' ? 'audit'
    : 'generic'

  return (
    <div className={cn(
      'space-y-2 rounded-lg p-3',
      isStrong && 'border border-accent-green/20 bg-accent-green/[0.03] shadow-[inset_0_1px_20px_rgba(0,255,136,0.04)]',
    )}>
      {visible.map((item, i) => {
        if (renderer === 'review') return <ReviewEvidenceRow key={i} item={item} />
        if (renderer === 'audit') return <AuditEvidenceRow key={i} item={item} />
        return <GenericEvidenceRow key={i} item={item} />
      })}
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

/** Scan-style evidence — URLs + titles + relevance. */
function GenericEvidenceRow({ item }: { item: EvidenceItem }) {
  // Tolerate dex-style items mistakenly routed here — show whatever's present.
  const fallbackText = item.value ?? item.note
  return (
    <div className="rounded-lg bg-bg-primary/40 border border-border/40 p-3">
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
        {!item.url && fallbackText && (
          <span className="text-xs text-text-secondary break-words">{fallbackText}</span>
        )}
      </div>
      {item.source && <div className="text-xs text-text-tertiary mt-1.5">Source: {item.source}</div>}
      {item.relevance && <div className="text-xs text-text-secondary mt-1">{item.relevance}</div>}
      {item.date && <div className="text-xs text-text-tertiary mt-1">{item.date}</div>}
    </div>
  )
}

/** Review-style evidence — monospace file:line list with optional note. */
function ReviewEvidenceRow({ item }: { item: EvidenceItem }) {
  const value = item.value ?? item.url ?? ''
  if (!value && !item.note) return null
  return (
    <div className="rounded-lg bg-bg-primary/40 border border-border/40 p-3">
      {value && (
        <code className="block text-xs text-accent-cyan font-mono break-all">{value}</code>
      )}
      {item.note && (
        <p className="text-xs text-text-secondary mt-1.5 leading-relaxed">{item.note}</p>
      )}
    </div>
  )
}

/** Audit-style evidence — references an audit_log row (clickable navigation is a future enhancement). */
function AuditEvidenceRow({ item }: { item: EvidenceItem }) {
  const ref = item.value ?? ''
  if (!ref) return null
  return (
    <div className="rounded-lg bg-bg-primary/40 border border-border/40 p-3">
      <div className="flex items-center gap-2">
        <span className="text-[10px] uppercase tracking-wider text-text-tertiary">Audit</span>
        <code className="text-xs text-text-secondary font-mono">{ref}</code>
      </div>
      {item.note && <p className="text-xs text-text-secondary mt-1.5">{item.note}</p>}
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

/** Extract short model name from provider/model format. */
function formatModelName(model: string): string {
  const parts = model.split('/')
  return parts.length > 1 ? parts[parts.length - 1] : model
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
  const navigate = useNavigate()
  const evidence = parseEvidence(proposal.evidence_json)
  const analysis = parseAnalysis(proposal.analysis_json)
  const isPending = proposal.status === 'pending'
  const isNewOrGap = proposal.type === 'new_product' || proposal.type === 'market_gap'
  const [askingDex, setAskingDex] = useState(false)
  const [askDexError, setAskDexError] = useState<string | null>(null)

  const handleAskDex = async () => {
    setAskingDex(true)
    setAskDexError(null)
    try {
      // Ensure a project session when the proposal is project-scoped, else
      // the global session. Re-uses an existing session rather than creating
      // a new one per spec §11 "Ask-Dex is chat injection, not a separate
      // thread type."
      const { session } = proposal.target_project_id
        ? await dexHq.ensureProjectSession(proposal.target_project_id)
        : await dexHq.ensureGlobalSession()

      const firstEvidence = evidence.slice(0, 2).map(e => {
        const label = e.value ?? e.url ?? e.title ?? ''
        return e.note ? `- ${label} — ${e.note}` : `- ${label}`
      }).filter(line => line.trim() !== '- ').join('\n')

      const body = [
        `**Proposal context — "${proposal.title}"**`,
        ``,
        proposal.summary,
        proposal.recommendation_rationale ? `\n_Dex's take: ${proposal.recommendation_rationale}_` : null,
        firstEvidence ? `\n**Top evidence:**\n${firstEvidence}` : null,
        `\n[Full proposal](/proposals) (status: \`${proposal.status}\`)`,
        ``,
        `You can now ask follow-up questions about this proposal.`,
      ].filter(Boolean).join('\n')

      await dexHq.addMessage(session.id, {
        role: 'system',
        body,
        meta_json: JSON.stringify({ kind: 'ask_dex_context', proposal_id: proposal.id }),
      })
      navigate(`/dex?session=${session.id}`)
    } catch (err) {
      setAskDexError((err as Error)?.message ?? 'Failed to open Dex chat')
    } finally {
      setAskingDex(false)
    }
  }

  // ─── Validation State ──────────────────────────────────────────────────
  const [validationReports, setValidationReports] = useState<ValidationReportType[]>([])
  const [activeReportId, setActiveReportId] = useState<string | null>(null)
  const [validating, setValidating] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [validationModel, setValidationModel] = useState<string | null>(null)
  const [validationDepth, setValidationDepth] = useState<ValidationDepth>('standard')

  const pollReport = useCallback(async (reportId: string) => {
    try {
      const report = await getReport(reportId)
      setValidationReports(prev => {
        const idx = prev.findIndex(r => r.id === reportId)
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = report
          return next
        }
        return [report, ...prev]
      })
      if (report.status === 'running') {
        setTimeout(() => pollReport(reportId), 3000)
      }
    } catch { /* report may not exist yet */ }
  }, [])

  // Load all validation reports for this proposal
  useEffect(() => {
    getReportsForProposal(proposal.id).then(reports => {
      if (reports.length > 0) {
        setValidationReports(reports)
        setActiveReportId(reports[0].id)
        // Poll any running reports
        for (const r of reports) {
          if (r.status === 'running') pollReport(r.id)
        }
      }
    }).catch(() => {})
  }, [proposal.id, pollReport])

  const handleValidate = async () => {
    setValidating(true)
    setValidationError(null)
    try {
      const { report_id } = await triggerForProposal(proposal.id, validationDepth, validationModel)
      setActiveReportId(report_id)
      pollReport(report_id)
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Validation failed')
    } finally {
      setValidating(false)
    }
  }

  const activeReport = validationReports.find(r => r.id === activeReportId) || null
  const activeReportData = activeReport ? parseReportData(activeReport) : null

  const signalVariant = proposal.signal_strength === 'strong' ? 'green' as const
    : proposal.signal_strength === 'moderate' ? 'amber' as const
    : 'default' as const

  const typeVariant = proposal.type === 'new_product' ? 'cyan' as const
    : proposal.type === 'market_gap' ? 'magenta' as const
    : proposal.type === 'feature' ? 'purple' as const
    : proposal.type === 'improvement' ? 'green' as const
    : proposal.type === 'project_enhancement' ? 'purple' as const
    : proposal.type === 'project_issue' ? 'amber' as const
    : proposal.type === 'ps_improvement' ? 'amber' as const
    : proposal.type === 'research' ? 'cyan' as const
    : 'default' as const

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
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <Badge variant={signalVariant} dot>
                  {SIGNAL_LABELS[proposal.signal_strength]}
                </Badge>
                <Badge variant={typeVariant}>
                  {TYPE_LABELS[proposal.type]}
                </Badge>
                {proposal.target_project_id && (
                  <TargetProjectBadge targetProjectId={proposal.target_project_id} />
                )}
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
            <div className="flex items-start gap-1">
              <button
                type="button"
                onClick={handleAskDex}
                disabled={askingDex}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-accent-cyan/40 bg-accent-cyan/[0.08] text-xs font-medium text-accent-cyan hover:bg-accent-cyan/[0.18] transition-colors disabled:opacity-50"
                title="Open Dex HQ chat with this proposal pre-seeded as context"
              >
                {askingDex ? <Loader2 size={12} className="animate-spin" /> : <MessageSquare size={12} />}
                Ask Dex
              </button>
              <button
                onClick={onClose}
                className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
              >
                <X size={20} />
              </button>
            </div>
          </div>
          {askDexError && (
            <p className="text-xs text-accent-red mt-2">Ask Dex failed: {askDexError}</p>
          )}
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
              <EvidenceSection
                evidence={evidence}
                signalStrength={proposal.signal_strength}
                source={proposal.source}
              />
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
            <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">
              Market Validation
            </h3>

            {/* Report tabs — show when multiple reports exist */}
            {validationReports.length > 1 && (
              <div className="flex gap-1 overflow-x-auto mb-3 pb-1">
                {validationReports.map(r => (
                  <button
                    key={r.id}
                    onClick={() => setActiveReportId(r.id)}
                    className={cn(
                      'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap border transition-colors',
                      r.id === activeReportId
                        ? 'bg-bg-tertiary border-border text-text-primary'
                        : 'border-transparent text-text-tertiary hover:text-text-secondary hover:bg-bg-tertiary/50'
                    )}
                  >
                    {new Date(r.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
                    {r.model_used && r.model_used !== 'default' && (
                      <span className="text-text-tertiary">· {formatModelName(r.model_used)}</span>
                    )}
                    {r.status === 'running' && <Loader2 size={12} className="animate-spin text-accent-cyan" />}
                  </button>
                ))}
              </div>
            )}

            {/* Active report display */}
            {validationError && (
              <p className="text-xs text-accent-red mb-2">{validationError}</p>
            )}
            {activeReport?.status === 'running' && (
              <div className="rounded-lg bg-bg-secondary border border-border p-4 flex items-center gap-2 text-sm text-text-tertiary mb-3">
                <Loader2 size={14} className="animate-spin text-accent-cyan" />
                Validation running — analysing market data...
              </div>
            )}
            {activeReport?.status === 'failed' && (
              <div className="rounded-lg bg-accent-red/5 border border-accent-red/20 p-4 text-sm text-text-secondary mb-3">
                Validation failed. You can try again with the controls below.
              </div>
            )}
            {activeReportData && activeReport?.status === 'completed' && activeReport.recommendation && activeReport.confidence && (
              <ValidationReport
                report={activeReportData}
                recommendation={activeReport.recommendation}
                confidence={activeReport.confidence}
                costUsd={activeReport.cost_usd}
                completedAt={activeReport.completed_at}
              />
            )}

            {/* Validation controls */}
            {isPending && (
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <ModelSelector value={validationModel} onChange={setValidationModel} className="w-full sm:w-40" />
                <select
                  value={validationDepth}
                  onChange={e => setValidationDepth(e.target.value as ValidationDepth)}
                  className="h-8 rounded-lg border border-border bg-bg-secondary px-2 text-xs text-text-secondary"
                >
                  <option value="standard">Standard</option>
                  <option value="deep">Deep</option>
                </select>
                <Button size="sm" variant="secondary" onClick={handleValidate} disabled={validating} className="w-full sm:w-auto min-h-[44px] sm:min-h-0">
                  {validating ? <Loader2 size={14} className="animate-spin mr-1" /> : <Search size={14} className="mr-1" />}
                  {validationReports.length > 0 ? 'Re-validate' : 'Validate'}
                </Button>
              </div>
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
