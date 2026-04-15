/**
 * ActivityFeed — reusable cross-project activity stream component.
 *
 * Renders a chronological list of audit_log events. Used by:
 *   - the standalone /activity page (07e)
 *   - (Phase B) the Dex HQ Activity tab — passes `showFilters={false}`
 *
 * Designed so the consumer controls filters either via the built-in filter
 * bar (showFilters=true) or externally (passes `filters` prop, controls UI).
 *
 * @module components/activity/ActivityFeed
 */
import { useState, type ReactNode } from 'react'
import { ListTodo, Calendar as CalendarIcon, FileCheck, Flag, Lightbulb, Search, Folder, Activity, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useActivityFeed } from '@/hooks/useActivityFeed'
import { ProjectPill } from '@/components/ui/ProjectPill'
import { formatDateTime } from '@/services/dateTimeFormat'
import { formatDuration } from '@/utils/duration'
import type { ActivityFilters, ActivityItem } from '@/types/activity'

interface ActivityFeedProps {
  /** Filters applied to every fetch. Memoise from the consumer to avoid refetches. */
  filters?: ActivityFilters
  /** Render the built-in filter bar (project / entity-type / event-type chips). */
  showFilters?: boolean
  /** Notified when the user changes filters via the built-in bar. */
  onFiltersChange?: (next: ActivityFilters) => void
  /** Override the polling interval (ms). Default 10s. 0 disables polling. */
  pollInterval?: number
  /** Replace the empty state. */
  emptyState?: ReactNode
  /** Click handler — defaults to navigating via the row's deep link. */
  onItemClick?: (item: ActivityItem) => void
}

/** Map entity_type → glyph for the row leading icon. */
const ENTITY_ICONS: Record<string, LucideIcon> = {
  task: ListTodo,
  job: CalendarIcon,
  deliverable: FileCheck,
  gate: Flag,
  proposal: Lightbulb,
  scan: Search,
  project: Folder,
}

/** Tone class per entity_type — keeps icons visually distinct. */
const ENTITY_TONES: Record<string, string> = {
  task: 'text-accent-cyan',
  job: 'text-accent-blue',
  deliverable: 'text-accent-green',
  gate: 'text-accent-amber',
  proposal: 'text-accent-purple',
  scan: 'text-accent-magenta',
  project: 'text-accent-yellow',
}

/**
 * Default click handler: navigates to the most useful destination per entity
 * type. Override via the `onItemClick` prop.
 */
function defaultNavigate(item: ActivityItem): void {
  if (item.entity_type === 'task' && item.project_id) {
    window.location.assign(`/projects/${item.project_id}`)
  } else if (item.entity_type === 'job') {
    window.location.assign('/calendar')
  } else if (item.entity_type === 'proposal') {
    window.location.assign('/proposals')
  } else if (item.project_id) {
    window.location.assign(`/projects/${item.project_id}`)
  }
}

export function ActivityFeed({
  filters = {},
  showFilters = true,
  onFiltersChange,
  pollInterval = 10_000,
  emptyState,
  onItemClick,
}: ActivityFeedProps): JSX.Element {
  const { items, isLoading, isFetchingNextPage, hasNextPage, fetchNextPage, isPolling } = useActivityFeed({ filters, pollInterval })

  // Local entity-type filter — applied client-side on top of the parent's filters.
  // Lets the in-component filter bar work without round-tripping through the
  // consumer's `onFiltersChange` for trivial UX state.
  const [localEntityFilter, setLocalEntityFilter] = useState<string | null>(null)
  const visible = localEntityFilter ? items.filter((it) => it.entity_type === localEntityFilter) : items

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      {showFilters && (
        <FilterBar
          activeEntity={localEntityFilter}
          onEntityChange={(v) => {
            setLocalEntityFilter(v)
            onFiltersChange?.({ ...filters, entity_type: v ?? undefined })
          }}
          isPolling={isPolling}
        />
      )}

      <div className="flex-1 min-h-0 overflow-y-auto rounded-lg border border-border-subtle bg-bg-secondary divide-y divide-border-subtle">
        {isLoading && visible.length === 0 ? (
          <div className="text-center py-12 text-text-tertiary text-sm">Loading activity…</div>
        ) : visible.length === 0 ? (
          emptyState ?? <div className="text-center py-12 text-text-tertiary text-sm">No activity yet.</div>
        ) : (
          <>
            {visible.map((item) => (
              <ActivityRow
                key={item.id}
                item={item}
                onClick={() => (onItemClick ? onItemClick(item) : defaultNavigate(item))}
              />
            ))}
            {hasNextPage && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={fetchNextPage}
                  disabled={isFetchingNextPage}
                  className="px-4 py-1.5 text-xs font-medium text-accent-cyan hover:bg-accent-cyan/10 rounded-md disabled:opacity-50"
                >
                  {isFetchingNextPage ? 'Loading…' : 'Load older'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Single activity row — icon, message, project chip, optional cost/duration, timestamp. */
function ActivityRow({ item, onClick }: { item: ActivityItem; onClick: () => void }): JSX.Element {
  const Icon: LucideIcon = (item.entity_type ? ENTITY_ICONS[item.entity_type] : undefined) ?? Activity
  const tone = (item.entity_type ? ENTITY_TONES[item.entity_type] : undefined) ?? 'text-text-tertiary'

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-start gap-3 w-full px-4 py-2.5 text-left text-xs hover:bg-bg-hover transition-colors"
    >
      <Icon size={14} className={cn('shrink-0 mt-0.5', tone)} aria-hidden />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="text-[10px] uppercase tracking-wider text-text-tertiary">{item.event_type}</span>
          {item.project_id && (
            <ProjectPill projectId={item.project_id} projectName={item.project_name ?? undefined} variant="pill" />
          )}
        </div>
        <div className="text-text-primary break-words">{item.message}</div>
        {(item.duration_sec != null || item.cost_usd != null) && (
          <div className="flex items-center gap-3 mt-1 text-[10px] text-text-tertiary font-mono tabular-nums">
            {item.duration_sec != null && <span>ran {formatDuration(item.duration_sec)}</span>}
            {item.cost_usd != null && item.cost_usd > 0 && <span>${item.cost_usd.toFixed(2)}</span>}
          </div>
        )}
      </div>
      <span className="shrink-0 text-[10px] text-text-tertiary font-mono tabular-nums" title={item.timestamp}>
        {formatDateTime(item.timestamp)}
      </span>
    </button>
  )
}

/** Filter bar — entity-type chips + a tiny "polling" indicator. */
function FilterBar({ activeEntity, onEntityChange, isPolling }: {
  activeEntity: string | null
  onEntityChange: (v: string | null) => void
  isPolling: boolean
}): JSX.Element {
  const chips: { v: string | null; l: string }[] = [
    { v: null, l: 'All' },
    { v: 'task', l: 'Tasks' },
    { v: 'job', l: 'Jobs' },
    { v: 'deliverable', l: 'Deliverables' },
    { v: 'gate', l: 'Gates' },
    { v: 'proposal', l: 'Proposals' },
    { v: 'scan', l: 'Scans' },
  ]
  return (
    <div className="flex items-center gap-2 px-1">
      <div className="flex flex-wrap items-center gap-1">
        {chips.map((c) => (
          <button
            key={c.l}
            type="button"
            onClick={() => onEntityChange(c.v)}
            className={cn(
              'px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors',
              activeEntity === c.v
                ? 'bg-accent-cyan/15 text-accent-cyan border border-accent-cyan/30'
                : 'bg-bg-tertiary text-text-tertiary hover:text-text-primary border border-transparent',
            )}
          >
            {c.l}
          </button>
        ))}
      </div>
      <span
        className={cn('ml-auto text-[10px] text-text-tertiary transition-opacity', isPolling ? 'opacity-100' : 'opacity-40')}
        title={isPolling ? 'Checking for new activity…' : 'Live'}
      >
        ● live
      </span>
    </div>
  )
}
