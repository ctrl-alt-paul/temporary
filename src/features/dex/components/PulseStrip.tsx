/**
 * Pulse strip — top bar (56px) showing live Dex state.
 * 5 metrics left-aligned, Sleep + STOP + gear right-aligned.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.1, docs/dex/10e-pulse-strip.md
 */
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Settings, Moon, Sun, OctagonX, BookOpen } from 'lucide-react'
import { ConfirmDialog, Modal, Button } from '@/components/ui'
import { getHeartbeat, sleepDex, wakeDex, stopDex, resumeDex } from '@/services/DexHqService'
import { cn } from '@/lib/utils'
import type { HeartbeatState, DexStatus } from '@/types/dex'

interface Props {
  compact?: boolean
  onShowCanvasTab?: (tab: string) => void
  onOpenGuide?: () => void
}

/** Format seconds-ago for heartbeat display. */
function formatAgo(isoDate: string | null): string {
  if (!isoDate) return '—'
  const sec = Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000)
  if (sec < 60) return `${sec}s ago`
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`
  return `${Math.floor(sec / 3600)}h ago`
}

const SLEEP_OPTIONS = [
  { label: '30 minutes', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '2 hours', minutes: 120 },
  { label: '4 hours', minutes: 240 },
  { label: 'Overnight', minutes: 480 },
  { label: 'Until tomorrow', minutes: 960 },
  { label: 'Indefinite', minutes: 0 },
]

export function PulseStrip({ compact, onShowCanvasTab, onOpenGuide }: Props) {
  const navigate = useNavigate()
  const [showSleep, setShowSleep] = useState(false)
  const [showStop, setShowStop] = useState(false)
  const [sleepMinutes, setSleepMinutes] = useState(60)
  const [localAgo, setLocalAgo] = useState('—')

  const { data: heartbeat } = useQuery<HeartbeatState>({
    queryKey: ['dex-heartbeat'],
    queryFn: getHeartbeat,
    refetchInterval: 5_000,
  })

  const hb = heartbeat ?? {
    last_check: null, running_jobs: 0, pending_approvals: 0,
    failures_today: 0, active_projects: 0, active_monitors: 0, status: 'starting' as DexStatus,
  }

  // Tick the heartbeat timestamp locally every second between polls
  useEffect(() => {
    setLocalAgo(formatAgo(hb.last_check))
    const id = setInterval(() => setLocalAgo(formatAgo(hb.last_check)), 1000)
    return () => clearInterval(id)
  }, [hb.last_check])

  const isSleeping = hb.status === 'sleeping'
  const isStopped = hb.status === 'stopped'

  const handleSleep = async () => {
    try {
      await sleepDex(sleepMinutes)
      setShowSleep(false)
    } catch (err) {
      console.error('[PulseStrip] Sleep failed:', err)
    }
  }

  const handleStop = async () => {
    try {
      await stopDex('hard')
      setShowStop(false)
    } catch (err) {
      console.error('[PulseStrip] Stop failed:', err)
    }
  }

  const handleWakeOrResume = async () => {
    try {
      if (isStopped) await resumeDex()
      else await wakeDex()
    } catch (err) {
      console.error('[PulseStrip] Wake/resume failed:', err)
    }
  }

  if (compact) {
    return (
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-border bg-bg-secondary shrink-0">
        {hb.running_jobs > 0 && (
          <span className="text-xs text-accent-green font-medium">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent-green mr-1" />
            {hb.running_jobs} running
          </span>
        )}
        {hb.pending_approvals > 0 && (
          <button
            type="button"
            onClick={() => onShowCanvasTab?.('approvals')}
            className="text-xs text-accent-amber font-medium hover:text-accent-amber/80"
          >
            {hb.pending_approvals} approvals
          </button>
        )}
        <span className="flex-1" />
        <span className="text-[10px] text-text-tertiary">{localAgo}</span>
        {onOpenGuide && (
          <button
            type="button"
            onClick={onOpenGuide}
            className="p-1.5 rounded-md text-accent-cyan hover:bg-accent-cyan/10 transition-colors touch-manipulation"
            title="Dex Guide"
          >
            <BookOpen className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => navigate('/dex/settings')}
          className="p-1.5 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors touch-manipulation"
          title="Dex Settings"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>
    )
  }

  return (
    <>
      <div className={cn(
        'flex items-center gap-4 px-4 h-14 border-b border-border bg-bg-secondary shrink-0',
        isStopped && 'bg-accent-red/10 border-accent-red/30'
      )}>
        {/* Metrics */}
        <button
          type="button"
          onClick={() => navigate('/calendar')}
          className="flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors"
        >
          <span className={cn(
            'inline-block w-2 h-2 rounded-full',
            hb.running_jobs > 0 ? 'bg-accent-green animate-pulse' : 'bg-text-tertiary'
          )} />
          <span className="font-medium">{hb.running_jobs}</span> running
        </button>

        <button
          type="button"
          onClick={() => onShowCanvasTab?.('approvals')}
          className={cn(
            'text-xs transition-colors',
            hb.pending_approvals > 0 ? 'text-accent-amber hover:text-accent-amber/80 font-medium' : 'text-text-secondary hover:text-text-primary'
          )}
        >
          {hb.pending_approvals} approvals
        </button>

        <button
          type="button"
          onClick={() => navigate('/credits')}
          className="text-xs text-text-secondary hover:text-text-primary transition-colors"
        >
          Credits —
        </button>

        <button
          type="button"
          onClick={() => onShowCanvasTab?.('activity')}
          className={cn(
            'text-xs transition-colors',
            hb.failures_today > 0 ? 'text-accent-red font-medium' : 'text-text-secondary hover:text-text-primary'
          )}
        >
          {hb.failures_today} failure{hb.failures_today !== 1 ? 's' : ''} today
        </button>

        <span className="text-xs text-text-tertiary" title={`${hb.active_projects} projects · ${hb.active_monitors} monitors · ${hb.status}`}>
          {localAgo}
        </span>

        <span className="flex-1" />

        {/* Status indicator */}
        {isStopped && <span className="text-xs text-accent-red font-bold uppercase tracking-wider">STOPPED</span>}
        {isSleeping && <span className="text-xs text-accent-purple font-medium">sleeping</span>}

        {/* Controls */}
        {onOpenGuide && (
          <button
            type="button"
            onClick={onOpenGuide}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium text-accent-cyan bg-accent-cyan/8 hover:bg-accent-cyan/15 transition-colors"
            title="What can I ask Dex?"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Guide
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate('/dex/settings')}
          className="p-1.5 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
          title="Dex Settings"
        >
          <Settings className="w-4 h-4" />
        </button>

        {isSleeping || isStopped ? (
          <button
            type="button"
            onClick={handleWakeOrResume}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 transition-colors"
          >
            <Sun className="w-3.5 h-3.5" />
            {isStopped ? 'Resume' : 'Wake'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowSleep(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-accent-purple/10 text-accent-purple hover:bg-accent-purple/20 transition-colors"
          >
            <Moon className="w-3.5 h-3.5" />
            Sleep
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowStop(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-accent-red/10 text-accent-red hover:bg-accent-red/20 transition-colors"
        >
          <OctagonX className="w-3.5 h-3.5" />
          STOP
        </button>
      </div>

      {/* Sleep dialog */}
      <Modal open={showSleep} onClose={() => setShowSleep(false)} title="Sleep Dex">
        <p className="text-xs text-text-secondary mb-3">
          Dex will stop autonomous actions for the chosen duration. STOP remains functional during sleep.
        </p>
        <div className="space-y-2 mb-4">
          <label className="text-xs text-text-tertiary">Duration</label>
          <select
            value={sleepMinutes}
            onChange={e => setSleepMinutes(Number(e.target.value))}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            {SLEEP_OPTIONS.map(opt => (
              <option key={opt.minutes} value={opt.minutes}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setShowSleep(false)}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={handleSleep}>Sleep</Button>
        </div>
      </Modal>

      {/* STOP confirm dialog */}
      <ConfirmDialog
        open={showStop}
        title="Emergency STOP"
        message="This will kill all running jobs and pause Dex everywhere. Are you sure?"
        confirmLabel="STOP Everything"
        confirmVariant="danger"
        onConfirm={handleStop}
        onCancel={() => setShowStop(false)}
      />
    </>
  )
}
