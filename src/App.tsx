import { useState, useEffect, useRef, useMemo } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sidebar, MobileAppBar } from '@/components/layout'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { useCreditsStatus } from '@/hooks/useCreditsStatus'
import { gateway } from '@/services'
import type { CreditsData, UsageWindow } from '@/types/credits'
import Dashboard from '@/pages/Dashboard'
import Activity from '@/pages/Activity'
import Chat from '@/pages/Chat'
import Sessions from '@/pages/Sessions'
import Memory from '@/pages/Memory'
import Projects from '@/pages/Projects'
import Prompts from '@/pages/Prompts'
import Settings from '@/pages/Settings'
import Analytics from '@/pages/Analytics'
import IdeasLab from '@/pages/IdeasLab'
import OrgChart from '@/pages/OrgChart'
import DevOps from '@/pages/DevOps'
import ProjectDetail from '@/pages/ProjectDetail'
import ProjectChat from '@/pages/ProjectChat'
import Tasks from '@/pages/Tasks'
import Credits from '@/pages/Credits'
import { cn } from '@/lib/utils'

type Tone = 'claude' | 'codex' | 'cursor' | 'extra'

interface StatusItem {
  id: string
  label: string
  pct: number
  resetsAt: string | null
  tone: Tone
  detail?: string
}

const TONE: Record<Tone, { text: string; bar: string; border: string }> = {
  claude: { text: 'text-[#bb86fc]', bar: 'bg-[#bb86fc]', border: 'border-[#bb86fc]/15' },
  codex:  { text: 'text-[#4ade80]', bar: 'bg-[#4ade80]', border: 'border-[#4ade80]/15' },
  cursor: { text: 'text-[#60a5fa]', bar: 'bg-[#60a5fa]', border: 'border-[#60a5fa]/15' },
  extra:  { text: 'text-[#fbbf24]', bar: 'bg-[#fbbf24]', border: 'border-[#fbbf24]/15' },
}

function fmtReset(r: string | null): string {
  if (!r) return ''
  const d = new Date(r), diff = d.getTime() - Date.now()
  if (diff <= 0) return 'now'
  if (diff < 86_400_000) return d.toLocaleTimeString('en-AU', { timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(' ', '')
  return d.toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', month: 'short', day: 'numeric' })
}

function fmtResetFull(r: string | null): string {
  if (!r) return ''
  const s = new Date(r).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  return s !== 'Invalid Date' ? s + ' AEST' : ''
}

function win(w: UsageWindow[] | undefined, l: string) { return w?.find((x) => x.label === l) }

function buildRows(data: CreditsData | undefined) {
  if (!data) return { primary: [], secondary: [], extra: null, mobilePrimary: [], mobileSecondary: [] }
  const cs = win(data.claude?.windows, 'Session'), cw = win(data.claude?.windows, 'Week')
  const sn = win(data.claude?.windows, 'Sonnet'), op = win(data.claude?.windows, 'Opus')
  const xs = win(data.codex?.windows, 'Session'), xw = win(data.codex?.windows, 'Week')
  const cu = data.cursor?.plan, ex = data.claude?.extraUsage
  const mk = (id: string, label: string, w: UsageWindow, tone: Tone): StatusItem => ({ id, label, pct: Math.round(w.utilization), resetsAt: w.resetsAt, tone })

  const primary = [
    cs && mk('cl-s', 'CL Session', cs, 'claude'), cw && mk('cl-w', 'CL Week', cw, 'claude'),
    xs && mk('cdx-s', 'CDX Session', xs, 'codex'), xw && mk('cdx-w', 'CDX Week', xw, 'codex'),
    cu ? { id: 'cur', label: 'Cursor', pct: Math.round(cu.totalPercentUsed), resetsAt: data.cursor?.billingCycleEnd ?? null, tone: 'cursor' as Tone } : null,
  ].filter(Boolean) as StatusItem[]

  const secondary = [sn && mk('cl-sn', 'CL Sonnet', sn, 'claude'), op && mk('cl-op', 'CL Opus', op, 'claude')].filter(Boolean) as StatusItem[]

  const sym = ex?.currency === 'USD' ? '$' : 'A$'
  const extra: StatusItem | null = ex?.isEnabled && ex.monthlyLimit && ex.monthlyLimit > 0
    ? { id: 'cl-ex', label: 'CL Extra', pct: Math.round((ex.usedCredits / ex.monthlyLimit) * 100), resetsAt: null, tone: 'extra', detail: `${sym}${ex.usedCredits.toFixed(2)} / ${sym}${ex.monthlyLimit.toFixed(2)}` }
    : null

  const mobilePrimary = [
    cs && mk('m-cl-s', 'CL Sess', cs, 'claude'), cw && mk('m-cl-w', 'CL Wk', cw, 'claude'),
    xs && mk('m-cdx-s', 'CDX Sess', xs, 'codex'), xw && mk('m-cdx-w', 'CDX Wk', xw, 'codex'),
  ].filter(Boolean) as StatusItem[]

  const mobileSecondary = [
    sn && mk('m-cl-sn', 'CL Sonnet', sn, 'claude'), op && mk('m-cl-op', 'CL Opus', op, 'claude'),
    cu ? { id: 'm-cur', label: 'Cursor', pct: Math.round(cu.totalPercentUsed), resetsAt: data.cursor?.billingCycleEnd ?? null, tone: 'cursor' as Tone } : null,
  ].filter(Boolean) as StatusItem[]

  return { primary, secondary, extra, mobilePrimary, mobileSecondary }
}

function Pill({ item, compact }: { item: StatusItem; compact?: boolean }) {
  const t = TONE[item.tone]
  return (
    <div className={cn('rounded-lg border bg-bg-tertiary/40 px-2 py-1 flex items-center gap-1.5 min-w-0', t.border)}>
      <span className={cn('text-[10px] font-bold uppercase tracking-wide whitespace-nowrap', t.text)}>{item.label}</span>
      <span className={cn('text-[12px] font-extrabold tabular-nums', t.text)}>{item.pct}%</span>
      {!compact && <span className="h-[3px] flex-1 min-w-[16px] rounded-full bg-white/8 overflow-hidden"><span className={cn('block h-full rounded-full', t.bar)} style={{ width: `${Math.min(100, item.pct)}%` }} /></span>}
      {!compact && fmtReset(item.resetsAt) && <span className="text-[10px] text-text-tertiary whitespace-nowrap">{fmtReset(item.resetsAt)}</span>}
    </div>
  )
}

function DetailCell({ item }: { item: StatusItem }) {
  const t = TONE[item.tone]
  return <span className={cn('text-[10px] truncate pl-2', t.text)} style={{ opacity: 0.65 }}>{item.detail ?? (fmtResetFull(item.resetsAt) || 'monthly')}</span>
}

export default function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState(gateway.status)
  const [expanded, setExpanded] = useState(false)
  const isDesktop = useIsDesktop()
  const queryClient = useQueryClient()
  const prevConnectedRef = useRef(gateway.connected)

  useEffect(() => {
    const unsubscribe = gateway.onStatusChange((status) => {
      setConnectionStatus(status)
      const was = prevConnectedRef.current
      const now = status === 'connected'
      if (!was && now) queryClient.invalidateQueries()
      prevConnectedRef.current = now
    })
    if (!gateway.connected) gateway.connect().catch(() => {})
    const onVis = () => { if (document.visibilityState === 'visible') gateway.reconnectIfNeeded() }
    const onNet = () => gateway.reconnectIfNeeded()
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('online', onNet)
    return () => { unsubscribe(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', onNet) }
  }, [queryClient])

  const isConnected = connectionStatus === 'connected'
  const data = useCreditsStatus()
  const rows = useMemo(() => buildRows(data), [data])
  const primaryCount = rows.primary.length
  const mobilePrimaryCount = rows.mobilePrimary.length

  return (
    <ErrorBoundary>
      <div className={isDesktop ? 'flex h-full bg-bg-primary' : 'flex flex-col h-full bg-bg-primary'}>
        {isDesktop ? <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} /> : <MobileAppBar />}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="border-b border-border bg-bg-secondary px-3 flex-shrink-0 text-left hover:bg-bg-secondary/90 transition-colors"
            style={{ paddingTop: 6, paddingBottom: expanded ? 8 : 6 }}
          >
            {isDesktop ? (
              <div className="space-y-1">
                {/* Row 1: Connected + $today + 5 primary pills — single grid */}
                <div style={{ display: 'grid', gridTemplateColumns: `auto auto repeat(${primaryCount}, minmax(0, 1fr))`, gap: 6, alignItems: 'center' }}>
                  <div className="flex items-center gap-2 pr-1">
                    <span className={cn('h-2 w-2 rounded-full flex-shrink-0', isConnected ? 'bg-accent-green shadow-[0_0_10px_rgba(34,197,94,0.6)]' : connectionStatus === 'connecting' ? 'bg-accent-yellow animate-pulse' : 'bg-accent-red')} />
                    <span className="text-[11px] font-semibold text-text-secondary whitespace-nowrap">{isConnected ? 'Connected' : connectionStatus === 'connecting' ? 'Connecting' : 'Disconnected'}</span>
                  </div>
                  <div className="flex items-center pr-1">
                    {data?.gateway?.todayUsd != null && <span className="text-[11px] font-bold text-accent-cyan tabular-nums whitespace-nowrap">${data.gateway.todayUsd.toFixed(2)} today</span>}
                  </div>
                  {rows.primary.map((item) => <Pill key={item.id} item={item} />)}
                </div>
                {expanded && (
                  <>
                    {/* Detail row — same grid, empty first 2 cols */}
                    <div style={{ display: 'grid', gridTemplateColumns: `auto auto repeat(${primaryCount}, minmax(0, 1fr))`, gap: 6 }}>
                      <span /><span />
                      {rows.primary.map((item) => <DetailCell key={`${item.id}-d`} item={item} />)}
                    </div>
                    {/* Sonnet / Opus */}
                    {rows.secondary.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${rows.secondary.length}, minmax(0, 1fr))`, gap: 6 }}>
                        {rows.secondary.map((item) => <Pill key={item.id} item={item} />)}
                      </div>
                    )}
                    {rows.secondary.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${rows.secondary.length}, minmax(0, 1fr))`, gap: 6 }}>
                        {rows.secondary.map((item) => <DetailCell key={`${item.id}-d`} item={item} />)}
                      </div>
                    )}
                    {/* Extra */}
                    {rows.extra && <div><Pill item={rows.extra} /></div>}
                    {rows.extra && <DetailCell item={rows.extra} />}
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                {/* Mobile row 1: Connected + $today + 4 compact pills */}
                <div style={{ display: 'grid', gridTemplateColumns: `auto auto repeat(${mobilePrimaryCount}, minmax(0, 1fr))`, gap: 4, alignItems: 'center' }}>
                  <div className="flex items-center gap-1.5">
                    <span className={cn('h-2 w-2 rounded-full flex-shrink-0', isConnected ? 'bg-accent-green shadow-[0_0_10px_rgba(34,197,94,0.6)]' : connectionStatus === 'connecting' ? 'bg-accent-yellow animate-pulse' : 'bg-accent-red')} />
                    <span className="text-[10px] font-semibold text-text-secondary whitespace-nowrap">{isConnected ? 'Connected' : 'Disconnected'}</span>
                  </div>
                  <div className="flex items-center">
                    {data?.gateway?.todayUsd != null && <span className="text-[10px] font-bold text-accent-cyan tabular-nums whitespace-nowrap">${data.gateway.todayUsd.toFixed(2)}</span>}
                  </div>
                  {rows.mobilePrimary.map((item) => <Pill key={item.id} item={item} compact />)}
                </div>
                {expanded && (
                  <>
                    {/* Mobile row 2: detail aligned under 4 pills */}
                    <div style={{ display: 'grid', gridTemplateColumns: `auto auto repeat(${mobilePrimaryCount}, minmax(0, 1fr))`, gap: 4 }}>
                      <span /><span />
                      {rows.mobilePrimary.map((item) => <DetailCell key={`${item.id}-d`} item={item} />)}
                    </div>
                    {/* Mobile row 3: Sonnet, Opus, Cursor */}
                    {rows.mobileSecondary.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${rows.mobileSecondary.length}, minmax(0, 1fr))`, gap: 4 }}>
                        {rows.mobileSecondary.map((item) => <Pill key={item.id} item={item} compact />)}
                      </div>
                    )}
                    {/* Mobile row 4: detail for those */}
                    {rows.mobileSecondary.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${rows.mobileSecondary.length}, minmax(0, 1fr))`, gap: 4 }}>
                        {rows.mobileSecondary.map((item) => <DetailCell key={`${item.id}-d`} item={item} />)}
                      </div>
                    )}
                    {/* Mobile row 5: Extra */}
                    {rows.extra && <div><Pill item={rows.extra} compact /></div>}
                  </>
                )}
              </div>
            )}
          </button>

          <Routes>
            <Route path="/" element={isDesktop ? <Dashboard /> : <Navigate to="/chat" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/ideas" element={<IdeasLab />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/org" element={<OrgChart />} />
            <Route path="/devops" element={<DevOps />} />
            <Route path="/projects/:id" element={<ProjectDetail />} />
            <Route path="/projects/:id/chat" element={<ProjectChat />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/sessions" element={<Sessions />} />
            <Route path="/memory" element={<Memory />} />
            <Route path="/prompts" element={<Prompts />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/credits" element={<Credits />} />
          </Routes>
        </main>
      </div>
    </ErrorBoundary>
  )
}
