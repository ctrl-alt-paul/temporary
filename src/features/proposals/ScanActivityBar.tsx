import { Clock, Radio } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ScanInfo {
  id: string
  mode: string
  status: string
  proposals_found: number
  cost_usd: number
  started_at: string
  finished_at: string | null
}

const MODE_NAMES: Record<string, string> = {
  open: 'Open Scan',
  competitive: 'Competitive Scan',
  feature: 'Feature Scan',
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

interface ScanActivityBarProps {
  scans: ScanInfo[]
}

export function ScanActivityBar({ scans }: ScanActivityBarProps) {
  const lastScan = scans.find((s) => s.status === 'completed' || s.status === 'failed')
  const runningScan = scans.find((s) => s.status === 'running')

  if (!lastScan && !runningScan) return null

  return (
    <div className="mt-6 rounded-lg border border-border bg-bg-secondary/50 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-text-tertiary">
        {runningScan && (
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-cyan opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent-cyan" />
            </span>
            <Radio size={14} className="text-accent-cyan" />
            <span>
              Scan running: <span className="text-text-secondary">{MODE_NAMES[runningScan.mode] ?? runningScan.mode}</span>
            </span>
          </div>
        )}
        {lastScan && (
          <>
            <div className="flex items-center gap-2">
              <Clock size={14} />
              <span>
                Last scan:{' '}
                <span className="text-text-secondary">{MODE_NAMES[lastScan.mode] ?? lastScan.mode}</span>
                {' · '}
                <span className={cn(
                  lastScan.status === 'completed' ? 'text-accent-green' : 'text-accent-red'
                )}>
                  {lastScan.status}
                </span>
                {' · '}
                {timeAgo(lastScan.finished_at ?? lastScan.started_at)}
              </span>
            </div>
            <div>
              {lastScan.proposals_found} proposal{lastScan.proposals_found !== 1 ? 's' : ''} found
            </div>
            {lastScan.cost_usd > 0 && (
              <div className="text-accent-amber">${lastScan.cost_usd.toFixed(2)}</div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
