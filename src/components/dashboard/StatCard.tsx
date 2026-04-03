/**
 * StatCard — reusable stat card with icon, value, label, and optional error state.
 * @module components/dashboard/StatCard
 */
import { WifiOff } from 'lucide-react'
import { Card } from '@/components/ui'

/** Props for the StatCard component. */
interface StatCardProps {
  icon: React.ComponentType<{ className?: string }>
  iconBg: string
  value: number | string
  label: string
  error?: any
  children?: React.ReactNode
}

/** Renders a card with an icon, large value, label, optional error, and optional children. */
export function StatCard({ icon: Icon, iconBg, value, label, error: err, children }: StatCardProps) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3 mb-2">
        <div className={`p-2 ${iconBg} rounded-lg`}><Icon className="w-5 h-5" /></div>
        <div>
          <p className="text-2xl font-semibold text-text-primary">{value}</p>
          <p className="text-xs text-text-tertiary">{label}</p>
        </div>
      </div>
      {err && <div className="flex items-center gap-2 text-xs text-accent-red mb-2"><WifiOff className="w-3 h-3" />{err.message}</div>}
      {children}
    </Card>
  )
}
