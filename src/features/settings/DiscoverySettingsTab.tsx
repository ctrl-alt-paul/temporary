import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle, Button, Badge, Input, EmptyState } from '@/components/ui'
import {
  Radar, Play, Square, Trash2, Clock, DollarSign, Zap, ChevronDown, ChevronUp,
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  listProfiles, updateProfile, deleteProfile, runProfile,
  listScans, type ScanProfile, type ScanRun,
} from '@/services/ScanService'
import {
  getSchedulerStatus, startScheduler, stopScheduler, setMonthlyBudget,
  type SchedulerStatus,
} from '@/services/SchedulerService'

const MODE_BADGES: Record<string, { label: string; variant: 'cyan' | 'purple' | 'green' }> = {
  open: { label: 'Open', variant: 'cyan' },
  competitive: { label: 'Competitive', variant: 'purple' },
  feature: { label: 'Feature', variant: 'green' },
}

const DEPTH_BADGES: Record<string, { label: string; variant: 'default' | 'amber' }> = {
  quick: { label: 'Quick', variant: 'default' },
  deep: { label: 'Deep', variant: 'amber' },
}

const SCHEDULE_OPTIONS = [
  { value: '', label: 'Off' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

// ─── Component ──────────────────────────────────────────────────────────────

export default function DiscoverySettingsTab() {
  const qc = useQueryClient()
  const [historyOpen, setHistoryOpen] = useState(false)

  // Queries
  const schedulerQ = useQuery<SchedulerStatus>({
    queryKey: ['scheduler-status'],
    queryFn: getSchedulerStatus,
    refetchInterval: 10_000,
  })
  const profilesQ = useQuery<ScanProfile[]>({
    queryKey: ['scan-profiles'],
    queryFn: listProfiles,
  })
  const scansQ = useQuery<ScanRun[]>({
    queryKey: ['scans'],
    queryFn: () => listScans(),
    enabled: historyOpen,
  })

  // Mutations
  const startMut = useMutation({ mutationFn: startScheduler, onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-status'] }) })
  const stopMut = useMutation({ mutationFn: stopScheduler, onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-status'] }) })
  const budgetMut = useMutation({ mutationFn: setMonthlyBudget, onSuccess: () => qc.invalidateQueries({ queryKey: ['scheduler-status'] }) })
  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ScanProfile> }) => updateProfile(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scan-profiles'] }),
  })
  const deleteMut = useMutation({
    mutationFn: deleteProfile,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['scan-profiles'] }),
  })
  const runMut = useMutation({
    mutationFn: runProfile,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['scan-profiles'] })
      qc.invalidateQueries({ queryKey: ['scans'] })
    },
  })

  const scheduler = schedulerQ.data
  const profiles = profilesQ.data ?? []
  const scans = scansQ.data ?? []

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Global Settings */}
      <GlobalSettings
        scheduler={scheduler}
        onStart={() => startMut.mutate()}
        onStop={() => stopMut.mutate()}
        onBudgetChange={(v) => budgetMut.mutate(v)}
        isStarting={startMut.isPending}
        isStopping={stopMut.isPending}
      />

      {/* Scan Profiles */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Radar className="w-4 h-4" />
            Scan Profiles
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {profiles.length === 0 ? (
            <EmptyState icon={Radar} message="No scan profiles" description="Create a profile from the Proposals page to configure automated scans." />
          ) : (
            profiles.map((p) => (
              <ProfileCard
                key={p.id}
                profile={p}
                onUpdate={(data) => updateMut.mutate({ id: p.id, data })}
                onDelete={() => deleteMut.mutate(p.id)}
                onRun={() => runMut.mutate(p.id)}
                isRunning={runMut.isPending && false}
              />
            ))
          )}
        </CardContent>
      </Card>

      {/* Scan History */}
      <Card>
        <CardHeader>
          <button
            className="flex items-center gap-2 w-full text-left"
            onClick={() => setHistoryOpen((o) => !o)}
          >
            <CardTitle className="flex items-center gap-2 flex-1">
              <Clock className="w-4 h-4" />
              Scan History
            </CardTitle>
            {historyOpen ? <ChevronUp className="w-4 h-4 text-text-tertiary" /> : <ChevronDown className="w-4 h-4 text-text-tertiary" />}
          </button>
        </CardHeader>
        <AnimatePresence>
          {historyOpen && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <CardContent>
                <ScanHistoryTable scans={scans.slice(0, 20)} />
              </CardContent>
            </motion.div>
          )}
        </AnimatePresence>
      </Card>
    </div>
  )
}

// ─── Global Settings ────────────────────────────────────────────────────────

function GlobalSettings({
  scheduler,
  onStart,
  onStop,
  onBudgetChange,
  isStarting,
  isStopping,
}: {
  scheduler: SchedulerStatus | undefined
  onStart: () => void
  onStop: () => void
  onBudgetChange: (v: number) => void
  isStarting: boolean
  isStopping: boolean
}) {
  const [budgetInput, setBudgetInput] = useState('')

  const handleBudgetSave = () => {
    const val = parseFloat(budgetInput)
    if (!isNaN(val) && val >= 0) onBudgetChange(val)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <DollarSign className="w-4 h-4" />
          Global Settings
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Scheduler status */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 bg-bg-tertiary rounded-lg">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className={`w-2.5 h-2.5 rounded-full ${scheduler?.running ? 'bg-accent-cyan animate-pulse' : 'bg-text-tertiary'}`} />
            <div>
              <p className="text-sm font-medium text-text-primary">
                Scheduler {scheduler?.running ? 'Running' : 'Stopped'}
              </p>
              <p className="text-xs text-text-tertiary">
                Checks profiles every 60s for due scans
              </p>
            </div>
          </div>
          {scheduler?.running ? (
            <Button variant="secondary" size="sm" onClick={onStop} isLoading={isStopping}>
              <Square className="w-3.5 h-3.5" />
              Stop
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={onStart} isLoading={isStarting}>
              <Play className="w-3.5 h-3.5" />
              Start
            </Button>
          )}
        </div>

        {/* Monthly budget */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <Input
              label="Monthly Scan Budget ($)"
              type="number"
              min={0}
              step={0.5}
              placeholder={String(scheduler?.monthlyBudget ?? 10)}
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
            />
          </div>
          <Button variant="secondary" size="sm" onClick={handleBudgetSave} className="mt-5">
            Save
          </Button>
        </div>

        {/* Spend indicator */}
        {scheduler && (
          <div className="flex items-center gap-2 text-xs text-text-tertiary">
            <DollarSign className="w-3 h-3" />
            <span>
              This month: ${scheduler.monthlySpend.toFixed(2)} / ${scheduler.monthlyBudget.toFixed(2)}
            </span>
            {scheduler.monthlySpend >= scheduler.monthlyBudget && (
              <Badge variant="error">Budget exceeded</Badge>
            )}
          </div>
        )}

        {/* Auto-escalation note */}
        <div className="flex items-center gap-2 p-3 bg-bg-tertiary rounded-lg">
          <Zap className="w-4 h-4 text-accent-amber flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-text-primary">Auto-Escalation</p>
            <p className="text-xs text-text-tertiary">
              Quick scans with strong signals automatically trigger a deep scan (budget permitting).
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// ─── Profile Card ───────────────────────────────────────────────────────────

function ProfileCard({
  profile,
  onUpdate,
  onDelete,
  onRun,
  isRunning,
}: {
  profile: ScanProfile
  onUpdate: (data: Partial<ScanProfile>) => void
  onDelete: () => void
  onRun: () => void
  isRunning: boolean
}) {
  const mode = MODE_BADGES[profile.mode] ?? { label: profile.mode, variant: 'default' as const }
  const depth = DEPTH_BADGES[profile.depth] ?? { label: profile.depth, variant: 'default' as const }

  const borderColor: Record<string, string> = {
    open: 'border-l-accent-cyan',
    competitive: 'border-l-accent-purple',
    feature: 'border-l-accent-green',
  }

  return (
    <div className={`p-4 rounded-xl border border-border border-l-4 ${borderColor[profile.mode] ?? 'border-l-border'} bg-bg-secondary space-y-3`}>
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-medium text-text-primary truncate">{profile.name}</span>
          <Badge variant={mode.variant}>{mode.label}</Badge>
          <Badge variant={depth.variant}>{depth.label}</Badge>
        </div>
        <label className="flex items-center gap-2 cursor-pointer flex-shrink-0">
          <span className="text-xs text-text-tertiary">{profile.enabled ? 'On' : 'Off'}</span>
          <button
            onClick={() => onUpdate({ enabled: profile.enabled ? 0 : 1 })}
            className={`relative w-9 h-5 rounded-full transition-colors ${profile.enabled ? 'bg-accent-cyan' : 'bg-bg-tertiary'}`}
          >
            <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${profile.enabled ? 'translate-x-4' : ''}`} />
          </button>
        </label>
      </div>

      {/* Schedule + budget row */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-text-tertiary" />
          <select
            value={profile.schedule ?? ''}
            onChange={(e) => onUpdate({ schedule: e.target.value || null } as Partial<ScanProfile>)}
            className="bg-bg-tertiary text-text-primary text-xs rounded-lg px-3 py-1.5 min-h-[44px] border border-border focus:outline-none focus:border-accent-cyan focus:ring-1 focus:ring-accent-cyan/30 appearance-none cursor-pointer pr-7 bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2212%22%20height%3D%2212%22%20fill%3D%22%238888aa%22%20viewBox%3D%220%200%2024%2024%22%3E%3Cpath%20d%3D%22M7%2010l5%205%205-5z%22%2F%3E%3C%2Fsvg%3E')] bg-no-repeat bg-[right_6px_center]"
          >
            {SCHEDULE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <DollarSign className="w-3.5 h-3.5 text-text-tertiary" />
          <input
            type="number"
            min={0}
            step={0.1}
            value={profile.budget_cap_usd}
            onChange={(e) => onUpdate({ budget_cap_usd: parseFloat(e.target.value) || 0 })}
            className="w-20 min-h-[44px] bg-bg-tertiary text-text-primary text-xs rounded-md px-2 py-1 border border-border focus:outline-none focus:border-accent-cyan"
          />
          <span className="text-xs text-text-tertiary">/mo cap</span>
        </div>
      </div>

      {/* Last run info */}
      {profile.last_run_at && (
        <p className="text-xs text-text-tertiary">
          Last run: {new Date(profile.last_run_at).toLocaleString()}
          {profile.next_run_at && <> &middot; Next: {new Date(profile.next_run_at).toLocaleString()}</>}
        </p>
      )}

      {/* Actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
        <Button variant="primary" size="sm" onClick={onRun} isLoading={isRunning}>
          <Play className="w-3.5 h-3.5" />
          Run Now
        </Button>
        <Button variant="ghost" size="sm" onClick={onDelete}>
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  )
}

// ─── Scan History Table ─────────────────────────────────────────────────────

function ScanHistoryTable({ scans }: { scans: ScanRun[] }) {
  if (scans.length === 0) {
    return <EmptyState icon={Clock} message="No scan history" description="Run a scan to see results here." />
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-border text-text-tertiary text-xs">
            <th className="text-left py-2 pr-3 font-medium">Date</th>
            <th className="text-left py-2 pr-3 font-medium">Mode</th>
            <th className="text-left py-2 pr-3 font-medium">Depth</th>
            <th className="text-right py-2 pr-3 font-medium">Proposals</th>
            <th className="text-right py-2 pr-3 font-medium">Cost</th>
            <th className="text-left py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {scans.map((s) => (
            <tr key={s.id} className="border-b border-border/50 hover:bg-bg-tertiary/30 transition-colors">
              <td className="py-2 pr-3 text-text-secondary text-xs">
                {s.created_at ? new Date(s.created_at).toLocaleDateString() : '—'}
              </td>
              <td className="py-2 pr-3">
                <Badge variant={MODE_BADGES[s.mode]?.variant ?? 'default'}>
                  {MODE_BADGES[s.mode]?.label ?? s.mode}
                </Badge>
              </td>
              <td className="py-2 pr-3">
                <Badge variant={DEPTH_BADGES[s.depth]?.variant ?? 'default'}>
                  {DEPTH_BADGES[s.depth]?.label ?? s.depth}
                </Badge>
              </td>
              <td className="py-2 pr-3 text-right text-text-primary">{s.proposals_found ?? s.proposals_created ?? 0}</td>
              <td className="py-2 pr-3 text-right text-text-tertiary">${(s.cost_usd ?? 0).toFixed(3)}</td>
              <td className="py-2">
                <ScanStatusDot status={s.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ScanStatusDot({ status }: { status: string }) {
  const colors: Record<string, string> = {
    running: 'bg-accent-cyan animate-pulse',
    completed: 'bg-accent-green',
    failed: 'bg-accent-red',
    cancelled: 'bg-text-tertiary',
    queued: 'bg-accent-amber',
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
      <span className={`w-2 h-2 rounded-full ${colors[status] ?? 'bg-text-tertiary'}`} />
      {status}
    </span>
  )
}
