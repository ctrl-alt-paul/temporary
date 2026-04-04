/**
 * ValidationReport — shared component for displaying market validation reports.
 * Used by ProposalDetail and ProjectDetailPage/MarketAnalysisPanel.
 */
import { ExternalLink, AlertTriangle, TrendingUp, Users, DollarSign, Rocket, Wrench, Shield } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs'
import type {
  ReportData,
  ChallengeData,
  ValidationRecommendation,
  Confidence,
} from '@/services/MarketValidationService'
import { RECOMMENDATION_LABELS } from '@/services/MarketValidationService'

// ─── Verdict Bar ────────────────────────────────────────────────────────────

const VERDICT_STYLES: Record<string, string> = {
  pursue: 'bg-accent-green/10 border-accent-green/40 shadow-[0_0_20px_rgba(34,197,94,0.1)]',
  monetise_now: 'bg-accent-green/10 border-accent-green/40 shadow-[0_0_20px_rgba(34,197,94,0.1)]',
  park: 'bg-accent-amber/10 border-accent-amber/40',
  monetise_after: 'bg-accent-amber/10 border-accent-amber/40',
  kill: 'bg-accent-red/10 border-accent-red/40',
  shelve: 'bg-accent-red/10 border-accent-red/40',
  pivot: 'bg-accent-cyan/10 border-accent-cyan/40',
  open_source: 'bg-accent-purple/10 border-accent-purple/40',
}

const VERDICT_TEXT: Record<string, string> = {
  pursue: 'text-accent-green',
  monetise_now: 'text-accent-green',
  park: 'text-accent-amber',
  monetise_after: 'text-accent-amber',
  kill: 'text-accent-red',
  shelve: 'text-accent-red',
  pivot: 'text-accent-cyan',
  open_source: 'text-accent-purple',
}

function VerdictBar({
  recommendation,
  confidence,
  costUsd,
  completedAt,
}: {
  recommendation: ValidationRecommendation
  confidence: Confidence
  costUsd: number | null
  completedAt: string | null
}) {
  const style = VERDICT_STYLES[recommendation] || ''
  const textColor = VERDICT_TEXT[recommendation] || 'text-text-primary'
  const confVariant = confidence === 'high' ? 'green' as const
    : confidence === 'medium' ? 'amber' as const
    : 'red' as const

  return (
    <div className={`rounded-xl border px-4 py-4 sm:px-6 sm:py-5 ${style}`}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          <span className={`text-xl sm:text-2xl font-extrabold uppercase tracking-widest drop-shadow-lg ${textColor}`}>
            {RECOMMENDATION_LABELS[recommendation] || recommendation}
          </span>
          <Badge variant={confVariant} className="px-3 py-1 rounded-full text-xs font-semibold">
            {confidence} confidence
          </Badge>
        </div>
        <div className="flex items-center gap-4 text-xs text-text-tertiary">
          {costUsd != null && (
            <span className="flex items-center gap-1">
              <DollarSign size={12} />
              ${costUsd.toFixed(4)}
            </span>
          )}
          {completedAt && (
            <span>{new Date(completedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Tab Sections ───────────────────────────────────────────────────────────

function CompetitorsTab({ data }: { data: ReportData['competitors'] }) {
  if (!data) return <p className="text-text-tertiary text-sm">No competitor data available.</p>
  return (
    <div className="space-y-4">
      {data.entries?.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-text-tertiary uppercase tracking-wider">
                <th className="pb-2 pr-3">Name</th>
                <th className="pb-2 pr-3">Pricing</th>
                <th className="pb-2 pr-3">Strengths</th>
                <th className="pb-2">Weaknesses</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((c, i) => (
                <tr key={i} className="border-b border-border/40">
                  <td className="py-2 pr-3">
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noopener noreferrer"
                        className="text-accent-cyan hover:underline flex items-center gap-1">
                        {c.name} <ExternalLink size={10} />
                      </a>
                    ) : c.name}
                  </td>
                  <td className="py-2 pr-3 text-text-secondary">{c.pricing}</td>
                  <td className="py-2 pr-3 text-text-secondary">{c.strengths}</td>
                  <td className="py-2 text-text-secondary">{c.weaknesses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.your_position && (
        <div className="rounded-lg bg-bg-tertiary/50 border border-border/40 p-3">
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1">Your Position</p>
          <p className="text-sm text-text-secondary">{data.your_position}</p>
        </div>
      )}
      {data.gap_summary && (
        <div className="rounded-lg bg-bg-tertiary/50 border border-border/40 p-3">
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1">Gap Summary</p>
          <p className="text-sm text-text-secondary">{data.gap_summary}</p>
        </div>
      )}
    </div>
  )
}

function DemandTab({ data }: { data: ReportData['demand'] }) {
  if (!data) return <p className="text-text-tertiary text-sm">No demand data available.</p>
  const sentimentColor = (s: string) =>
    s === 'positive' ? 'text-accent-green' : s === 'negative' ? 'text-accent-red' : 'text-accent-amber'

  return (
    <div className="space-y-3">
      {data.signals?.map((sig, i) => (
        <div key={i} className="rounded-lg bg-bg-primary/40 border border-border/40 p-3">
          <div className="flex items-start justify-between gap-2 mb-1">
            <span className="text-sm font-medium text-text-primary">{sig.source}</span>
            <span className={`text-xs font-medium ${sentimentColor(sig.sentiment)}`}>{sig.sentiment}</span>
          </div>
          <p className="text-sm text-text-secondary">{sig.detail}</p>
          {sig.url && (
            <a href={sig.url} target="_blank" rel="noopener noreferrer"
              className="text-xs text-accent-cyan hover:underline flex items-center gap-1 mt-1">
              <ExternalLink size={10} /> Source
            </a>
          )}
        </div>
      ))}
      {data.signal_quality && (
        <p className="text-xs text-text-tertiary">Signal Quality: {data.signal_quality}</p>
      )}
      {data.sustained_demand != null && (
        <Badge variant={data.sustained_demand ? 'green' : 'amber'}>
          {data.sustained_demand ? 'Sustained demand' : 'Uncertain demand'}
        </Badge>
      )}
    </div>
  )
}

function UsersTab({ data }: { data: ReportData['target_users'] }) {
  if (!data) return <p className="text-text-tertiary text-sm">No user data available.</p>
  const fields = [
    { label: 'Primary Audience', value: data.primary },
    { label: 'Secondary Audience', value: data.secondary },
    { label: 'Current Solution', value: data.current_solution },
    { label: 'Willingness to Pay', value: data.willingness_to_pay },
    { label: 'Unmet Needs', value: data.gap_for_projects },
  ]
  return (
    <div className="space-y-3">
      {fields.filter(f => f.value).map((f, i) => (
        <div key={i} className="rounded-lg bg-bg-tertiary/50 border border-border/40 p-3">
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1">{f.label}</p>
          <p className="text-sm text-text-secondary">{f.value}</p>
        </div>
      ))}
    </div>
  )
}

function MonetisationTab({ data }: { data: ReportData['monetisation'] }) {
  if (!data) return <p className="text-text-tertiary text-sm">No monetisation data available.</p>
  return (
    <div className="space-y-3">
      {data.recommended_strategy && (
        <div className="rounded-lg bg-accent-green/5 border border-accent-green/20 p-3">
          <p className="text-xs font-semibold text-accent-green uppercase mb-1">Recommended Strategy</p>
          <p className="text-sm text-text-secondary">{data.recommended_strategy}</p>
        </div>
      )}
      {data.models?.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {data.models.map((m, i) => <Badge key={i} variant="cyan">{m}</Badge>)}
        </div>
      )}
      {data.pricing_benchmarks && <InfoBlock label="Pricing Benchmarks" value={data.pricing_benchmarks} />}
      {data.pricing_rationale && <InfoBlock label="Pricing Rationale" value={data.pricing_rationale} />}
      {data.free_vs_paid_split && <InfoBlock label="Free vs Paid" value={data.free_vs_paid_split} />}
      {data.revenue_estimate && <InfoBlock label="Revenue Estimate" value={data.revenue_estimate} />}
    </div>
  )
}

function GoToMarketTab({ data }: { data: ReportData['go_to_market'] }) {
  if (!data) return <p className="text-text-tertiary text-sm">No go-to-market data available.</p>
  return (
    <div className="space-y-3">
      {data.channels?.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1.5">Channels</p>
          <div className="flex flex-wrap gap-1.5">
            {data.channels.map((c, i) => <Badge key={i} variant="cyan">{c}</Badge>)}
          </div>
        </div>
      )}
      {data.communities?.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1.5">Communities</p>
          <div className="flex flex-wrap gap-1.5">
            {data.communities.map((c, i) => <Badge key={i} variant="purple">{c}</Badge>)}
          </div>
        </div>
      )}
      {data.launch_sequence && <InfoBlock label="Launch Sequence" value={data.launch_sequence} />}
      {data.minimum_viable_launch && <InfoBlock label="Minimum Viable Launch" value={data.minimum_viable_launch} />}
      {data.pre_launch_requirements && <InfoBlock label="Pre-launch Requirements" value={data.pre_launch_requirements} />}
    </div>
  )
}

function EffortTab({ data }: { data: ReportData['effort_vs_opportunity'] }) {
  if (!data) return <p className="text-text-tertiary text-sm">No effort data available.</p>
  const effortVariant = data.build_effort === 'small' ? 'green' as const
    : data.build_effort === 'medium' ? 'amber' as const
    : 'red' as const

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-xs text-text-tertiary">Build Effort:</span>
        <Badge variant={effortVariant}>{data.build_effort}</Badge>
      </div>
      {data.key_challenges?.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1.5">Key Challenges</p>
          <ul className="space-y-1">
            {data.key_challenges.map((c, i) => (
              <li key={i} className="text-sm text-text-secondary flex items-start gap-2">
                <AlertTriangle size={12} className="text-accent-amber mt-0.5 flex-shrink-0" /> {c}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.maintenance_burden && <InfoBlock label="Maintenance Burden" value={data.maintenance_burden} />}
      {data.market_size_proxy && <InfoBlock label="Market Size" value={data.market_size_proxy} />}
      {data.roi_estimate && <InfoBlock label="ROI Estimate" value={data.roi_estimate} />}
    </div>
  )
}

function RisksTab({ data }: { data: ReportData['risks'] }) {
  if (!data) return <p className="text-text-tertiary text-sm">No risk data available.</p>
  const categories = [
    { label: 'Technical', items: data.technical, icon: <Wrench size={12} className="text-accent-cyan" /> },
    { label: 'Market', items: data.market, icon: <TrendingUp size={12} className="text-accent-amber" /> },
    { label: 'Execution', items: data.execution, icon: <Rocket size={12} className="text-accent-magenta" /> },
    { label: 'Regulatory', items: data.regulatory, icon: <Shield size={12} className="text-accent-red" /> },
  ]

  return (
    <div className="space-y-3">
      {categories.filter(c => c.items?.length > 0).map((cat, i) => (
        <div key={i}>
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1.5 flex items-center gap-1.5">
            {cat.icon} {cat.label}
          </p>
          <ul className="space-y-1">
            {cat.items.map((r, j) => (
              <li key={j} className="text-sm text-text-secondary pl-4 border-l-2 border-border/60 py-0.5">{r}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

// ─── Challenge Section ──────────────────────────────────────────────────────

function ChallengeSection({ data }: { data: ChallengeData }) {
  if (!data) return null
  const adjColor = data.confidence_adjustment === 'lower' ? 'text-accent-red'
    : data.confidence_adjustment === 'raise' ? 'text-accent-green'
    : 'text-accent-amber'

  return (
    <div className="rounded-lg border-l-[3px] border-l-accent-amber bg-accent-amber/5 border border-accent-amber/20 p-4 space-y-3">
      <div className="flex items-center gap-2">
        <AlertTriangle size={16} className="text-accent-amber" />
        <span className="text-sm font-semibold text-text-primary">Devil&apos;s Advocate</span>
        <span className={`text-xs font-medium ${adjColor}`}>
          Confidence: {data.confidence_adjustment}
        </span>
      </div>
      {data.competitor_challenges && <ChallengeItem label="Competition" text={data.competitor_challenges} />}
      {data.demand_challenges && <ChallengeItem label="Demand" text={data.demand_challenges} />}
      {data.monetisation_challenges && <ChallengeItem label="Monetisation" text={data.monetisation_challenges} />}
      {data.go_to_market_challenges && <ChallengeItem label="Go-to-Market" text={data.go_to_market_challenges} />}
      {data.overlooked_risks?.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-text-tertiary uppercase mb-1">Overlooked Risks</p>
          <ul className="space-y-1">
            {data.overlooked_risks.map((r, i) => (
              <li key={i} className="text-sm text-text-secondary flex items-start gap-2">
                <AlertTriangle size={12} className="text-accent-red mt-0.5 flex-shrink-0" /> {r}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.adjusted_recommendation && (
        <p className="text-sm text-text-secondary italic">{data.adjusted_recommendation}</p>
      )}
    </div>
  )
}

function ChallengeItem({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-xs font-semibold text-text-tertiary uppercase mb-0.5">{label}</p>
      <p className="text-sm text-text-secondary">{text}</p>
    </div>
  )
}

// ─── Shared Helper ──────────────────────────────────────────────────────────

function InfoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-bg-tertiary/50 border border-border/40 p-3">
      <p className="text-xs font-semibold text-text-tertiary uppercase mb-1">{label}</p>
      <p className="text-sm text-text-secondary">{value}</p>
    </div>
  )
}

// ─── Main Component ─────────────────────────────────────────────────────────

interface ValidationReportProps {
  report: ReportData
  recommendation: ValidationRecommendation
  confidence: Confidence
  costUsd?: number | null
  completedAt?: string | null
}

export function ValidationReport({
  report,
  recommendation,
  confidence,
  costUsd = null,
  completedAt = null,
}: ValidationReportProps) {
  return (
    <div className="space-y-4">
      <VerdictBar
        recommendation={recommendation}
        confidence={confidence}
        costUsd={costUsd}
        completedAt={completedAt}
      />

      {/* Rationale */}
      {report.rationale && (
        <div className="border-l-[3px] border-l-accent-cyan pl-4 text-sm text-text-secondary leading-relaxed">
          {report.rationale}
        </div>
      )}

      {/* Next Steps */}
      {report.next_steps?.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {report.next_steps.map((s, i) => (
            <Badge key={i} variant="default">{s}</Badge>
          ))}
        </div>
      )}

      {/* Tabbed Sections */}
      <Tabs defaultValue="competitors">
        <TabsList className="overflow-x-auto whitespace-nowrap flex-nowrap sm:flex-wrap -mx-1 px-1">
          <TabsTrigger value="competitors"><span className="flex items-center gap-1"><TrendingUp size={12} /> Competitors</span></TabsTrigger>
          <TabsTrigger value="demand"><span className="flex items-center gap-1"><TrendingUp size={12} /> Demand</span></TabsTrigger>
          <TabsTrigger value="users"><span className="flex items-center gap-1"><Users size={12} /> Users</span></TabsTrigger>
          <TabsTrigger value="monetisation"><span className="flex items-center gap-1"><DollarSign size={12} /> Monetisation</span></TabsTrigger>
          <TabsTrigger value="gtm"><span className="flex items-center gap-1"><Rocket size={12} /> GTM</span></TabsTrigger>
          <TabsTrigger value="effort"><span className="flex items-center gap-1"><Wrench size={12} /> Effort</span></TabsTrigger>
          <TabsTrigger value="risks"><span className="flex items-center gap-1"><Shield size={12} /> Risks</span></TabsTrigger>
        </TabsList>

        <TabsContent value="competitors" className="pt-4"><CompetitorsTab data={report.competitors} /></TabsContent>
        <TabsContent value="demand" className="pt-4"><DemandTab data={report.demand} /></TabsContent>
        <TabsContent value="users" className="pt-4"><UsersTab data={report.target_users} /></TabsContent>
        <TabsContent value="monetisation" className="pt-4"><MonetisationTab data={report.monetisation} /></TabsContent>
        <TabsContent value="gtm" className="pt-4"><GoToMarketTab data={report.go_to_market} /></TabsContent>
        <TabsContent value="effort" className="pt-4"><EffortTab data={report.effort_vs_opportunity} /></TabsContent>
        <TabsContent value="risks" className="pt-4"><RisksTab data={report.risks} /></TabsContent>
      </Tabs>

      {/* Challenge Section */}
      {report.challenges && <ChallengeSection data={report.challenges} />}
    </div>
  )
}
