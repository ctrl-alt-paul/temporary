import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import { Inbox, Radar } from 'lucide-react'
import { PageContainer, PageHeader } from '@/components/layout'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs'
import { ListSkeleton } from '@/components/ui/ListSkeleton'
import { EmptyState } from '@/components/ui/EmptyState'
import { cn } from '@/lib/utils'
import * as ProposalService from '@/services/ProposalService'
import * as ScanService from '@/services/ScanService'
import type { Proposal } from '@/services/ProposalService'
import { SOURCE_LABELS } from '@/services/ProposalService'
import type { ScanMode, ScanDepth } from '@/services/ScanService'
import { MetricsBar } from './MetricsBar'
import { ProposalCard } from './ProposalCard'
import { ProposalDetail } from './ProposalDetail'
import { ScanActivityBar } from './ScanActivityBar'
import { RunScanModal } from './RunScanModal'
import { ScanProgress } from './ScanProgress'
import { ProposalCompareView } from './ProposalCompareView'

// ─── Helpers ───────────────────────────────────────────────────────────────

function isThisWeek(dateStr: string): boolean {
  const d = new Date(dateStr)
  const now = new Date()
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  return d >= weekAgo
}

type TabFilter = 'pending' | 'approved' | 'shelved' | 'all'
type SourceFilter = 'all' | 'open_scan' | 'dex_project_review' | 'dex_ps_audit' | 'dex_research' | 'ceo_request' | 'specialist_surfaced'

const SOURCE_CHIPS: { value: SourceFilter; label: string }[] = [
  { value: 'all',                 label: 'All' },
  { value: 'open_scan',           label: SOURCE_LABELS.open_scan },
  { value: 'dex_project_review',  label: SOURCE_LABELS.dex_project_review },
  { value: 'dex_ps_audit',        label: SOURCE_LABELS.dex_ps_audit },
  { value: 'dex_research',        label: SOURCE_LABELS.dex_research },
  { value: 'ceo_request',         label: SOURCE_LABELS.ceo_request },
  { value: 'specialist_surfaced', label: SOURCE_LABELS.specialist_surfaced },
]

// ─── Page ──────────────────────────────────────────────────────────────────

export default function ProposalsPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState<TabFilter>('pending')
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [selectedProposal, setSelectedProposal] = useState<Proposal | null>(null)
  const [showScanModal, setShowScanModal] = useState(false)
  const [activeScanId, setActiveScanId] = useState<string | null>(null)
  const [compare, setCompare] = useState<{ primary: { id: string; title: string }; other: { id: string; title: string } } | null>(null)

  // ── Data fetching ──────────────────────────────────────────────────────

  const { data: proposals, isLoading } = useQuery({
    queryKey: ['proposals'],
    queryFn: () => ProposalService.listProposals(),
    staleTime: 30_000,
  })

  const { data: stats } = useQuery({
    queryKey: ['proposals', 'stats'],
    queryFn: () => ProposalService.getStats(),
    staleTime: 30_000,
  })

  const { data: scans } = useQuery({
    queryKey: ['scans'],
    queryFn: () => ProposalService.listScans(),
    staleTime: 60_000,
  })

  // ── Mutations ──────────────────────────────────────────────────────────

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['proposals'] })
  }

  const approveMut = useMutation({
    mutationFn: ({ id, route, notes }: { id: string; route: 'ideas_lab' | 'project_chat'; notes?: string }) =>
      ProposalService.approveProposal(id, route, notes),
    onSuccess: (approvedProposal, variables) => {
      invalidate()
      setSelectedProposal(null)
      // Destination-aware navigation — approval posts a welcome message in
      // the target chat / idea, so take CEO there so the round-trip is
      // visible. Without this, the CEO just sees the card vanish from the
      // Pending tab with no indication that anything happened on the other
      // side (§10 §7 round-trip linkage).
      if (variables.route === 'project_chat' && approvedProposal?.target_project_id) {
        const sessionQs = approvedProposal.chat_session_id
          ? `?session=${approvedProposal.chat_session_id}`
          : ''
        navigate(`/projects/${approvedProposal.target_project_id}/chat${sessionQs}`)
      } else if (variables.route === 'ideas_lab' && approvedProposal?.target_idea_id) {
        navigate(`/ideas?idea=${approvedProposal.target_idea_id}`)
      } else if (variables.route === 'ideas_lab') {
        navigate('/ideas')
      }
    },
  })

  const rejectMut = useMutation({
    mutationFn: (id: string) => ProposalService.rejectProposal(id),
    onSuccess: () => {
      invalidate()
      setSelectedProposal(null)
    },
  })

  const shelveMut = useMutation({
    mutationFn: (id: string) => ProposalService.shelveProposal(id),
    onSuccess: () => {
      invalidate()
      setSelectedProposal(null)
    },
  })

  const reopenMut = useMutation({
    mutationFn: (id: string) => ProposalService.reopenProposal(id),
    onSuccess: () => {
      invalidate()
      setSelectedProposal(null)
    },
  })

  const runScanMut = useMutation({
    mutationFn: ({ mode, depth, config, model }: { mode: ScanMode; depth: ScanDepth; config: Record<string, unknown>; model?: string | null }) =>
      ScanService.runScan(mode, depth, config, model),
    onSuccess: (scan) => {
      setShowScanModal(false)
      setActiveScanId(scan.id)
      queryClient.invalidateQueries({ queryKey: ['scans'] })
    },
  })

  const isActioning = approveMut.isPending || rejectMut.isPending || shelveMut.isPending || reopenMut.isPending

  // ── Derived data ───────────────────────────────────────────────────────

  const filtered = useMemo(() => {
    if (!proposals) return []
    let rows = activeTab === 'all' ? proposals : proposals.filter((p) => p.status === activeTab)
    if (sourceFilter !== 'all') rows = rows.filter((p) => p.source === sourceFilter)
    return rows
  }, [proposals, activeTab, sourceFilter])

  const sourceCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const p of proposals ?? []) {
      if (!p.source) continue
      counts[p.source] = (counts[p.source] || 0) + 1
    }
    return counts
  }, [proposals])

  const weekCount = useMemo(
    () => (proposals ?? []).filter((p) => isThisWeek(p.created_at)).length,
    [proposals]
  )

  const totalSpend = useMemo(
    () => (scans ?? []).reduce((sum, s) => sum + (s.cost_usd ?? 0), 0),
    [scans]
  )

  // ── Handlers ───────────────────────────────────────────────────────────

  const handleApprove = (id: string, route: 'ideas_lab' | 'project_chat', notes?: string) => {
    approveMut.mutate({ id, route, notes })
  }

  const handleReject = (id: string) => rejectMut.mutate(id)
  const handleShelve = (id: string) => shelveMut.mutate(id)
  const handleReopen = (id: string) => reopenMut.mutate(id)

  // ── Render ─────────────────────────────────────────────────────────────

  return (
    <PageContainer>
      <PageHeader
        title="📬 Proposals"
        description="Discovery proposals from Dex scans"
        actions={
          <button
            type="button"
            onClick={() => setShowScanModal(true)}
            className="flex items-center gap-1.5 rounded-lg bg-accent-cyan px-3.5 py-2 text-sm font-medium text-bg-primary hover:bg-accent-cyan/90 transition-colors"
          >
            <Radar size={15} />
            Run Scan
          </button>
        }
      />

      {activeScanId && (
        <ScanProgress
          scanId={activeScanId}
          onComplete={() => setActiveScanId(null)}
          onCancel={() => setActiveScanId(null)}
        />
      )}

      <MetricsBar stats={stats} weekCount={weekCount} totalSpend={totalSpend} />

      {/* Source filter chip row (§10 §6.1) */}
      <div className="flex flex-wrap items-center gap-1.5 mb-4" role="tablist" aria-label="Filter by source">
        {SOURCE_CHIPS.map(chip => {
          const count = chip.value === 'all'
            ? (proposals?.length ?? 0)
            : (sourceCounts[chip.value] ?? 0)
          const active = sourceFilter === chip.value
          const disabled = chip.value !== 'all' && count === 0
          return (
            <button
              key={chip.value}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              onClick={() => setSourceFilter(chip.value)}
              className={cn(
                'px-3 py-1 rounded-full text-xs font-medium transition-colors',
                'border',
                active
                  ? 'bg-accent-cyan/15 text-accent-cyan border-accent-cyan/40'
                  : disabled
                    ? 'bg-transparent text-text-tertiary border-border/40 cursor-not-allowed opacity-50'
                    : 'bg-bg-tertiary text-text-secondary border-border hover:text-text-primary hover:border-border-hover',
              )}
            >
              {chip.label}
              {count > 0 && <span className="ml-1.5 text-[10px] opacity-70">{count}</span>}
            </button>
          )
        })}
      </div>

      <Tabs defaultValue="pending" onChange={(v) => setActiveTab(v as TabFilter)}>
        <TabsList className="mb-4">
          <TabsTrigger value="pending">
            <span className="flex items-center gap-1.5">
              Pending
              {(stats?.pending ?? 0) > 0 && (
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-accent-cyan text-bg-primary text-[11px] font-bold">
                  {stats?.pending}
                </span>
              )}
            </span>
          </TabsTrigger>
          <TabsTrigger value="approved">Approved</TabsTrigger>
          <TabsTrigger value="shelved">Shelved</TabsTrigger>
          <TabsTrigger value="all">All</TabsTrigger>
        </TabsList>

        {/* All tabs share the same content — filtering is done via activeTab */}
        {(['pending', 'approved', 'shelved', 'all'] as const).map((tab) => (
          <TabsContent key={tab} value={tab}>
            <ProposalList
              proposals={filtered}
              isLoading={isLoading}
              tab={tab}
              onApprove={handleApprove}
              onReject={handleReject}
              onShelve={handleShelve}
              onSelect={setSelectedProposal}
              onCompareMerge={(primary, other) => setCompare({ primary, other })}
              onReopen={handleReopen}
              isActioning={isActioning}
            />
          </TabsContent>
        ))}
      </Tabs>

      {scans && scans.length > 0 && <ScanActivityBar scans={scans} />}

      {/* Detail slide-in panel */}
      <AnimatePresence>
        {selectedProposal && (
          <ProposalDetail
            proposal={selectedProposal}
            onClose={() => setSelectedProposal(null)}
            onApprove={handleApprove}
            onReject={handleReject}
            onShelve={handleShelve}
            isActioning={isActioning}
          />
        )}
      </AnimatePresence>

      <RunScanModal
        open={showScanModal}
        onClose={() => setShowScanModal(false)}
        onSubmit={(mode, depth, config, model) => runScanMut.mutate({ mode, depth, config, model })}
        isSubmitting={runScanMut.isPending}
      />

      <AnimatePresence>
        {compare && (
          <ProposalCompareView
            primary={compare.primary}
            other={compare.other}
            onClose={() => setCompare(null)}
          />
        )}
      </AnimatePresence>
    </PageContainer>
  )
}

// ─── List sub-component ────────────────────────────────────────────────────

function ProposalList({
  proposals,
  isLoading,
  tab,
  onApprove,
  onReject,
  onShelve,
  onSelect,
  onCompareMerge,
  onReopen,
  isActioning,
}: {
  proposals: Proposal[]
  isLoading: boolean
  tab: TabFilter
  onApprove: (id: string, route: 'ideas_lab' | 'project_chat', notes?: string) => void
  onReject: (id: string) => void
  onShelve: (id: string) => void
  onSelect: (p: Proposal) => void
  onCompareMerge: (primary: { id: string; title: string }, other: { id: string; title: string }) => void
  onReopen: (id: string) => void
  isActioning: boolean
}) {
  if (isLoading) {
    return <ListSkeleton rows={4} />
  }

  if (proposals.length === 0) {
    const messages: Record<TabFilter, { msg: string; desc: string }> = {
      pending: { msg: 'No pending proposals', desc: 'Run a scan to discover new opportunities' },
      approved: { msg: 'No approved proposals yet', desc: 'Approve proposals to send them to Ideas Lab or Project Chat' },
      shelved: { msg: 'Nothing shelved', desc: 'Shelved proposals will appear here for later review' },
      all: { msg: 'No proposals found', desc: 'Run a discovery scan to get started' },
    }
    return (
      <EmptyState
        icon={Inbox}
        message={messages[tab].msg}
        description={messages[tab].desc}
      />
    )
  }

  return (
    <div className={cn('space-y-3')}>
      {proposals.map((p) => (
        <ProposalCard
          key={p.id}
          proposal={p}
          onApprove={onApprove}
          onReject={onReject}
          onShelve={onShelve}
          onSelect={onSelect}
          onCompareMerge={onCompareMerge}
          onReopen={onReopen}
          isActioning={isActioning}
        />
      ))}
    </div>
  )
}
