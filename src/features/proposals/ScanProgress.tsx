import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { X, Radio } from 'lucide-react'
import * as ScanService from '@/services/ScanService'

interface ScanProgressProps {
  scanId: string
  onComplete: () => void
  onCancel: () => void
}

const MODE_LABELS: Record<string, string> = {
  open: 'Open Scan',
  competitive: 'Competitive Scan',
  feature: 'Feature Scan',
}

export function ScanProgress({ scanId, onComplete, onCancel }: ScanProgressProps) {
  const queryClient = useQueryClient()

  const { data: scan } = useQuery({
    queryKey: ['scan', scanId],
    queryFn: () => ScanService.getScan(scanId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      if (status === 'running' || status === 'queued') return 3000
      return false
    },
    staleTime: 0,
  })

  // When scan completes, invalidate proposals and notify parent
  useEffect(() => {
    if (!scan) return
    if (scan.status === 'completed' || scan.status === 'failed' || scan.status === 'cancelled') {
      queryClient.invalidateQueries({ queryKey: ['proposals'] })
      queryClient.invalidateQueries({ queryKey: ['scans'] })
    }
  }, [scan?.status, queryClient])

  const isActive = scan?.status === 'running' || scan?.status === 'queued'

  async function handleCancel() {
    try {
      await ScanService.cancelScan(scanId)
      queryClient.invalidateQueries({ queryKey: ['scan', scanId] })
      onCancel()
    } catch {
      // ignore
    }
  }

  if (!scan) return null

  return (
    <div className="rounded-lg border border-accent-cyan/30 bg-accent-cyan/5 px-4 py-3 mb-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {isActive && <Radio size={16} className="text-accent-cyan animate-pulse" />}
          <div>
            <div className="text-sm font-medium text-text-primary">
              {MODE_LABELS[scan.mode] || scan.mode}
              {' — '}
              <span className="text-text-secondary">
                {scan.status === 'queued' && 'Starting...'}
                {scan.status === 'running' && 'Scanning...'}
                {scan.status === 'completed' && 'Completed'}
                {scan.status === 'failed' && 'Failed'}
                {scan.status === 'cancelled' && 'Cancelled'}
              </span>
            </div>
            <div className="flex items-center gap-4 text-xs text-text-tertiary mt-0.5">
              <span>{scan.proposals_found ?? 0} proposals found</span>
              {(scan.cost_usd ?? 0) > 0 && <span>${scan.cost_usd.toFixed(3)}</span>}
              {scan.error && <span className="text-accent-red">{scan.error}</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isActive && (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded px-2.5 py-1 text-xs border border-border text-text-secondary hover:text-text-primary hover:border-text-secondary transition-colors"
            >
              Cancel
            </button>
          )}
          {!isActive && (
            <button
              type="button"
              onClick={onComplete}
              className="text-text-tertiary hover:text-text-primary transition-colors"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {isActive && (
        <div className="mt-2 h-1 rounded-full bg-border overflow-hidden">
          <div className="h-full w-1/3 rounded-full bg-accent-cyan animate-[indeterminate_1.5s_ease-in-out_infinite]" />
        </div>
      )}

      <style>{`
        @keyframes indeterminate {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(400%); }
        }
      `}</style>
    </div>
  )
}
