import { type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Inbox, CheckCircle, Calendar, DollarSign } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProposalStats } from '@/services/ProposalService'

interface MetricCardProps {
  label: string
  value: string | number
  accentClass: string
  accentBorder: string
  icon: ReactNode
  glowPulse?: boolean
}

function MetricCard({ label, value, accentClass, accentBorder, icon, glowPulse }: MetricCardProps) {
  return (
    <div className="rounded-xl border border-border bg-bg-secondary/70 min-w-[120px] overflow-hidden">
      <div className={cn('h-[2px]', accentBorder)} />
      <div className="px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div
            className={cn(
              'text-2xl font-bold tabular-nums',
              accentClass,
              glowPulse && 'animate-glow-pulse'
            )}
          >
            {value}
          </div>
          <span className={cn('opacity-40', accentClass)}>{icon}</span>
        </div>
        <div className="text-xs text-text-tertiary mt-0.5">{label}</div>
      </div>
    </div>
  )
}

interface MetricsBarProps {
  stats: ProposalStats | undefined
  weekCount: number
  totalSpend: number
}

export function MetricsBar({ stats, weekCount, totalSpend }: MetricsBarProps) {
  return (
    <motion.div
      className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15 }}
    >
      <MetricCard
        label="Pending"
        value={stats?.pending ?? 0}
        accentClass="text-accent-cyan"
        accentBorder="bg-accent-cyan"
        icon={<Inbox size={18} />}
        glowPulse={(stats?.pending ?? 0) > 0}
      />
      <MetricCard
        label="Approved"
        value={stats?.approved ?? 0}
        accentClass="text-accent-green"
        accentBorder="bg-accent-green"
        icon={<CheckCircle size={18} />}
      />
      <MetricCard
        label="This Week"
        value={weekCount}
        accentClass="text-accent-purple"
        accentBorder="bg-accent-purple"
        icon={<Calendar size={18} />}
      />
      <MetricCard
        label="Scan Spend"
        value={`$${totalSpend.toFixed(2)}`}
        accentClass="text-accent-amber"
        accentBorder="bg-accent-amber"
        icon={<DollarSign size={18} />}
      />
    </motion.div>
  )
}
