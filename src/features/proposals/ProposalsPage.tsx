import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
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
import type { ScanMode, ScanDepth } from '@/services/ScanService'
import { MetricsBar } from './MetricsBar'
import { ProposalCard } from './ProposalCard'
import { ProposalDetail } from './ProposalDetail'
import { ScanActivityBar } from './ScanActivityBar'
import { RunScanModal } from './RunScanModal'
import { ScanProgress } from './ScanProgress'

// ─── Helpers ───────────────────────────────────────────────────────────────

function isThisWeek(dateStr: string): boolean {
  const d = new Date(dateStr)
  const now = new Date()
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  return d >= weekAgo
}

type TabFilter = 'pending' | 'approved' | 'shelved' | 'all'

// ─── Page ──────────────────────────────────────────────────────────────────

export default function ProposalsPage() {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<TabFilter>('pending')
  const [selectedProposal, setSelectedProposal] = useState<Proposal | null>(null)
  const [showScanModal, setShowScanModal] = useState(false)
  const [activeScanId, setActiveScanId] = useState<string | null>(null)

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
    onSuccess: () => {
      invalidate()
      setSelectedProposal(null)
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

  const runScanMut = useMutation({
    mutationFn: ({ mode, depth, config, model }: { mode: ScanMode; depth: ScanDepth; config: Record<string, unknown>; model?: string | null }) =>
      ScanService.runScan(mode, depth, config, model),
    onSuccess: (scan) => {
      setShowScanModal(false)
      setActiveScanId(scan.id)
      queryClient.invalidateQueries({ queryKey: ['scans'] })
    },
  })

  const isActioning = approveMut.isPending || rejectMut.isPending || shelveMut.isPending

  // ── Derived data ───────────────────────────────────────────────────────

  const filtered = useMemo(() => {
    if (!proposals) return []
    if (activeTab === 'all') return proposals
    return proposals.filter((p) => p.status === activeTab)
  }, [proposals, activeTab])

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
  isActioning,
}: {
  proposals: Proposal[]
  isLoading: boolean
  tab: TabFilter
  onApprove: (id: string, route: 'ideas_lab' | 'project_chat', notes?: string) => void
  onReject: (id: string) => void
  onShelve: (id: string) => void
  onSelect: (p: Proposal) => void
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
          isActioning={isActioning}
        />
      ))}
    </div>
  )
}
