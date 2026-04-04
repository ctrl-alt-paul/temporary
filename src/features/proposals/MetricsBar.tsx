import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import type { ProposalStats } from '@/services/ProposalService'

interface MetricCardProps {
  label: string
  value: string | number
  accentClass: string
  glowPulse?: boolean
}

function MetricCard({ label, value, accentClass, glowPulse }: MetricCardProps) {
  return (
    <div className="rounded-xl border border-border bg-bg-secondary/70 px-4 py-3 min-w-[120px]">
      <div
        className={cn(
          'text-2xl font-bold tabular-nums',
          accentClass,
          glowPulse && 'animate-glow-pulse'
        )}
      >
        {value}
      </div>
      <div className="text-xs text-text-tertiary mt-0.5">{label}</div>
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
        glowPulse={(stats?.pending ?? 0) > 0}
      />
      <MetricCard
        label="Approved"
        value={stats?.approved ?? 0}
        accentClass="text-accent-green"
      />
      <MetricCard
        label="This Week"
        value={weekCount}
        accentClass="text-accent-purple"
      />
      <MetricCard
        label="Scan Spend"
        value={`$${totalSpend.toFixed(2)}`}
        accentClass="text-accent-amber"
      />
    </motion.div>
  )
}
