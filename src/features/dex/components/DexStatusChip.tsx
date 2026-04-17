/**
 * DexStatusChip — small inline chip showing Dex's current status.
 * "Dex is watching" (green) / "sleeping" (purple) / "stopped" (red).
 * For embedding in Calendar, Credits, and other pages.
 * Spec: docs/dex/10n-integration-hooks.md §3
 * @module features/dex/components/DexStatusChip
 */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { getHeartbeat } from '@/services/DexHqService'
import { cn } from '@/lib/utils'

const STATUS_DISPLAY: Record<string, { label: string; dot: string; text: string }> = {
  watching: { label: 'Dex is watching', dot: 'bg-accent-green', text: 'text-accent-green' },
  sleeping: { label: 'Dex is sleeping', dot: 'bg-accent-purple', text: 'text-accent-purple' },
  stopped: { label: 'Dex stopped', dot: 'bg-accent-red', text: 'text-accent-red' },
  starting: { label: 'Dex starting', dot: 'bg-accent-amber', text: 'text-accent-amber' },
}

/** Small chip showing Dex status. Links to Dex HQ. */
export function DexStatusChip() {
  const { data } = useQuery({
    queryKey: ['dex-heartbeat'],
    queryFn: getHeartbeat,
    staleTime: 10_000,
    refetchInterval: 10_000,
  })

  const status = data?.status ?? 'starting'
  const display = STATUS_DISPLAY[status] ?? STATUS_DISPLAY.starting

  return (
    <Link
      to="/dex"
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium',
        'bg-bg-tertiary hover:bg-bg-hover transition-colors',
        display.text
      )}
      title={`${display.label} — click to open Dex HQ`}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', display.dot, status === 'watching' && 'animate-pulse')} />
      {display.label}
    </Link>
  )
}
