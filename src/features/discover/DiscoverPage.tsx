/**
 * DiscoverPage — dedicated page for managing discovery scans, profiles, and history.
 */
import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle, Button, Badge, EmptyState } from '@/components/ui'
import { Radar, Play, Square, Plus, DollarSign, Zap, Clock } from 'lucide-react'
import {
  listProfiles, createProfile, updateProfile, deleteProfile, runProfile,
  listScans, type ScanProfile,
} from '@/services/ScanService'
import {
  getSchedulerStatus, startScheduler, stopScheduler, setMonthlyBudget,
  type SchedulerStatus,
} from '@/services/SchedulerService'
import { RunScanModal } from '@/features/proposals/RunScanModal'
import { runScan } from '@/services/ScanService'
import { ProfileCard } from './components/ProfileCard'
import { ProfileEditModal } from './components/ProfileEditModal'
import { ScanHistoryTable } from './components/ScanHistoryTable'

export default function DiscoverPage() {
  const qc = useQueryClient()
  const [scanModalOpen, setScanModalOpen] = useState(false)
  const [editProfile, setEditProfile] = useState<ScanProfile | null>(null)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [budgetInput, setBudgetInput] = useState('')
  const [startingProfileId, setStartingProfileId] = useState<string | null>(null)
  const [activeProfileRuns, setActiveProfileRuns] = useState<Record<string, string>>({})

  // ─── Queries ───────────────────────────────────────────────────────────
  const schedulerQ = useQuery<SchedulerStatus>({
    queryKey: ['scheduler-status'],
    queryFn: getSchedulerStatus,
    refetchInterval: 10_000,
  })
  const profilesQ = useQuery<ScanProfile[]>({
    queryKey: ['scan-profiles'],
    queryFn: listProfiles,
  })
  const scansQ = useQuery({
    queryKey: ['scans'],
    queryFn: () => listScans(),
  })

  // ─── Mutations ─────────────────────────────────────────────────────────
  const startMut = useMutation({ mutationFn: startScheduler, onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-status'] }) })
  const stopMut = useMutation({ mutationFn: stopScheduler, onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-status'] }) })
  const budgetMut = useMutation({ mutationFn: setMonthlyBudget, onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-status'] }) })
  const createMut = useMutation({
    mutationFn: createProfile,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['scan-profiles'] }); setEditModalOpen(false) },
  })
  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ScanProfile> }) => updateProfile(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['scan-profiles'] }); setEditModalOpen(false) },
  })
  const deleteMut = useMutation({
    mutationFn: deleteProfile,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scan-profiles'] }),
  })
  const runProfileMut = useMutation({
    mutationFn: async (profileId: string) => {
      setStartingProfileId(profileId)
      const scan = await runProfile(profileId)
      return { profileId, scan }
    },
    onSuccess: ({ profileId, scan }) => {
      if (scan?.id) {
        setActiveProfileRuns((prev) => ({ ...prev, [profileId]: scan.id }))
      }
      qc.invalidateQueries({ queryKey: ['scan-profiles'] })
      qc.invalidateQueries({ queryKey: ['scans'] })
    },
    onSettled: () => {
      setStartingProfileId(null)
    },
  })
  const runScanMut = useMutation({
    mutationFn: ({ mode, depth, config, model }: { mode: string; depth: string; config: Record<string, unknown>; model?: string | null }) =>
      runScan(mode as 'open' | 'competitive' | 'feature', depth as 'quick' | 'deep', config, model),
    onSuccess: () => { setScanModalOpen(false); qc.invalidateQueries({ queryKey: ['scans'] }) },
  })

  const scheduler = schedulerQ.data
  const profiles = profilesQ.data ?? []
  const scans = scansQ.data ?? []

  const activeScanIds = useMemo(() => new Set(scans.filter((s: any) => s.status === 'queued' || s.status === 'running').map((s: any) => s.id)), [scans])

  const effectiveActiveProfileRuns = useMemo(() => {
    const next: Record<string, string> = {}
    for (const [profileId, scanId] of Object.entries(activeProfileRuns)) {
      if (activeScanIds.has(scanId)) next[profileId] = scanId
    }
    return next
  }, [activeProfileRuns, activeScanIds])

  const handleBudgetSave = () => {
    const val = parseFloat(budgetInput)
    if (!isNaN(val) && val >= 0) budgetMut.mutate(val)
  }

  const handleProfileSave = (data: {
    name: string
    mode: 'open' | 'competitive' | 'feature'
    depth: 'quick' | 'deep'
    config_json: string
    schedule: string | null
    budget_cap_usd: number
    model?: string | null
  }) => {
    if (editProfile) {
      updateMut.mutate({ id: editProfile.id, data: { ...data, schedule: data.schedule ?? undefined } })
    } else {
      createMut.mutate({ ...data, schedule: data.schedule ?? undefined })
    }
  }

  return (
    <PageContainer>
      <PageHeader title="Discovery" description="Manage scan profiles and discovery settings" />

      {/* ─── Quick Actions Bar ──────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 mb-6">
        <Button onClick={() => setScanModalOpen(true)} className="gap-1.5 w-full sm:w-auto min-h-[44px]">
          <Radar size={16} />
          Run Scan
        </Button>

        {/* Scheduler toggle */}
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-bg-secondary border border-border min-h-[44px]">
          <div className={`w-2 h-2 rounded-full ${scheduler?.running ? 'bg-accent-cyan animate-pulse' : 'bg-text-tertiary'}`} />
          <span className="text-xs text-text-secondary">
            Scheduler {scheduler?.running ? 'Running' : 'Stopped'}
          </span>
          {scheduler?.running ? (
            <Button variant="ghost" size="sm" onClick={() => stopMut.mutate()} isLoading={stopMut.isPending}>
              <Square size={12} />
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => startMut.mutate()} isLoading={startMut.isPending}>
              <Play size={12} />
            </Button>
          )}
        </div>

        {/* Monthly spend */}
        {scheduler && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-bg-secondary border border-border text-xs text-text-tertiary">
            <DollarSign size={12} />
            <span>${scheduler.monthlySpend.toFixed(2)} / ${scheduler.monthlyBudget.toFixed(2)}</span>
            {scheduler.monthlySpend >= scheduler.monthlyBudget && (
              <Badge variant="error">Over budget</Badge>
            )}
          </div>
        )}

        {/* Budget input */}
        <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ml-auto">
          <input
            type="number" min={0} step={0.5}
            placeholder={String(scheduler?.monthlyBudget ?? 10)}
            value={budgetInput}
            onChange={(e) => setBudgetInput(e.target.value)}
            className="flex-1 sm:w-20 sm:flex-none bg-bg-tertiary text-text-primary text-xs rounded-md px-2 py-1.5 min-h-[44px] sm:min-h-0 border border-border focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan transition-colors"
          />
          <Button variant="secondary" size="sm" onClick={handleBudgetSave} className="min-h-[44px] sm:min-h-0">Set Budget</Button>
        </div>
      </div>

      {/* Auto-escalation note */}
      <div className="flex items-center gap-2 p-3 mb-6 bg-bg-secondary border border-border rounded-lg">
        <Zap className="w-4 h-4 text-accent-amber flex-shrink-0" />
        <p className="text-xs text-text-tertiary">
          <span className="text-text-secondary font-medium">Auto-Escalation:</span> Quick scans with strong signals automatically trigger a deep scan (budget permitting).
        </p>
      </div>

      {/* ─── Scan Profiles ─────────────────────────────────────────────── */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Radar className="w-4 h-4" />
            Scan Profiles
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {profiles.map((p) => (
              <ProfileCard
                key={p.id}
                profile={p}
                onRun={() => runProfileMut.mutate(p.id)}
                onEdit={() => { setEditProfile(p); setEditModalOpen(true) }}
                onDelete={() => deleteMut.mutate(p.id)}
                onToggle={() => updateMut.mutate({ id: p.id, data: { enabled: p.enabled ? 0 : 1 } as Partial<ScanProfile> })}
                isRunning={startingProfileId === p.id || !!effectiveActiveProfileRuns[p.id]}
              />
            ))}

            {/* + New Profile card */}
            <button
              onClick={() => { setEditProfile(null); setEditModalOpen(true) }}
              className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed border-border hover:border-accent-cyan/40 text-text-tertiary hover:text-accent-cyan transition-colors min-h-[120px]"
            >
              <Plus size={24} />
              <span className="text-sm font-medium">New Profile</span>
            </button>
          </div>

          {profiles.length === 0 && (
            <div className="mb-3">
              <EmptyState icon={Radar} message="No scan profiles" description="Create a profile to configure automated scans." />
            </div>
          )}
        </CardContent>
      </Card>

      {/* ─── Scan History ──────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="w-4 h-4" />
            Scan History
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ScanHistoryTable scans={scans.slice(0, 30)} />
        </CardContent>
      </Card>

      {/* ─── Modals ────────────────────────────────────────────────────── */}
      <RunScanModal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        onSubmit={(mode, depth, config, model) => runScanMut.mutate({ mode, depth, config, model })}
        isSubmitting={runScanMut.isPending}
      />
      <ProfileEditModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        onSave={handleProfileSave}
        profile={editProfile}
        isSaving={createMut.isPending || updateMut.isPending}
      />
    </PageContainer>
  )
}
