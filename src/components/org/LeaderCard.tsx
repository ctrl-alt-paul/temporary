/**
 * @module components/org/LeaderCard
 * Leader card (CEO / Dex) for the org chart with icon, role badge, and glow.
 */
import { Badge } from '@/components/ui'
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'

/** Leader card displayed at the top of the org chart. */
export function LeaderCard({ name, role, subtitle, icon: Icon, badgeColour, iconBg, model }: {
  name: string; role: string; subtitle: string
  icon: React.ComponentType<{ className?: string }>
  badgeColour: string; iconBg: string; model?: string
}) {
  return (
    <div className="flex justify-center">
      <div className="relative w-full max-w-lg">
        <div className="flex justify-center mb-[-12px] relative z-10">
          <span className={cn('px-4 py-1 rounded-full text-[10px] font-bold uppercase tracking-[0.15em] border', badgeColour)}>
            {role}
          </span>
        </div>
        <div className="rounded-xl border border-border bg-bg-secondary px-6 py-5 pt-6" style={{ boxShadow: tokens.shadow.elevated }}>
          <div className="flex items-center gap-5">
            <div className={cn('w-14 h-14 rounded-xl flex items-center justify-center shrink-0', iconBg)}>
              <Icon className="w-7 h-7 text-bg-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3">
                <p className="text-xl font-bold text-text-primary">{name}</p>
                <Badge variant="green" dot className="text-[10px]">Active</Badge>
              </div>
              <p className="text-sm text-text-tertiary mt-0.5">{subtitle}</p>
              {model && <p className="text-xs font-mono text-accent-cyan mt-1.5">{model}</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
