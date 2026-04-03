/**
 * MetricCard — Compact card displaying a single metric with an icon,
 * label, value, and accent color. Used in the project report summary row.
 * @module
 */
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface MetricCardProps {
  icon: LucideIcon
  label: string
  value: string
  accent: string
}

const colorMap: Record<string, string> = {
  amber: 'text-accent-amber border-accent-amber/20 bg-accent-amber/5',
  cyan: 'text-accent-cyan border-accent-cyan/20 bg-accent-cyan/5',
  purple: 'text-accent-purple border-accent-purple/20 bg-accent-purple/5',
  green: 'text-accent-green border-accent-green/20 bg-accent-green/5',
  yellow: 'text-accent-yellow border-accent-yellow/20 bg-accent-yellow/5',
}

export function MetricCard({ icon: Icon, label, value, accent }: MetricCardProps) {
  return (
    <div className={cn('rounded-lg border p-2.5 space-y-1', colorMap[accent] || colorMap.cyan)}>
      <div className="flex items-center gap-1">
        <Icon className="w-3 h-3 opacity-60" /><span className="text-[10px] uppercase tracking-wider opacity-60">{label}</span>
      </div>
      <div className="text-lg font-bold font-mono">{value}</div>
    </div>
  )
}
