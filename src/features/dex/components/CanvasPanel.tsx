/**
 * Dex HQ canvas panel — right side, 4 tabs: Activity, Approvals, Plan, History.
 * Each tab is a full implementation with real data, filters, and actions.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.4, docs/dex/10i-10k
 * @module features/dex/components/CanvasPanel
 */
import { Activity, ShieldCheck, Map, Clock, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ActivityTab } from './ActivityTab'
import { ApprovalsTab } from './ApprovalsTab'
import { PlanTab } from './PlanTab'
import { HistoryTab } from './HistoryTab'

const TABS = [
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'plan', label: 'Plan', icon: Map },
  { id: 'history', label: 'History', icon: Clock },
] as const

interface Props {
  activeTab: string
  onTabChange: (tab: string) => void
  onClose?: () => void
  selectedProjectId?: string | null
  activeSessionId?: string | null
  className?: string
}

export function CanvasPanel({ activeTab, onTabChange, onClose, selectedProjectId, activeSessionId, className }: Props) {
  return (
    <div className={cn('flex flex-col min-h-0 overflow-hidden bg-bg-primary border-l border-border', className)}>
      {/* Tab bar */}
      <div className="flex items-center border-b border-border bg-bg-secondary shrink-0">
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors',
              activeTab === tab.id
                ? 'text-accent-cyan border-b-2 border-accent-cyan'
                : 'text-text-tertiary hover:text-text-primary'
            )}
          >
            <tab.icon className="w-3.5 h-3.5" />
            {tab.label}
          </button>
        ))}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="ml-auto p-2 text-text-tertiary hover:text-text-primary"
            title="Close canvas"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'activity' && <ActivityTab selectedProjectId={selectedProjectId} />}
        {activeTab === 'approvals' && <ApprovalsTab />}
        {activeTab === 'plan' && <PlanTab activeSessionId={activeSessionId} />}
        {activeTab === 'history' && <HistoryTab />}
      </div>
    </div>
  )
}
