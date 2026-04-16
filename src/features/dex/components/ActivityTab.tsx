/**
 * Activity canvas tab — chronological feed of Dex tool calls, sub-agent runs,
 * and system events. Filters by project, agent, status, time range.
 * Group-by-project toggle. Infinite scroll via intersection observer.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.4, docs/dex/10i-canvas-activity.md
 * @module features/dex/components/ActivityTab
 */
import { useState, useRef, useEffect, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle, XCircle, Clock, Loader2 } from 'lucide-react'
import { AgentIcon } from '@/components/ui/AgentIcon'
import { cn } from '@/lib/utils'
import { getActivity } from '@/services/DexHqService'
import type { DexActivityItem } from '@/types/dex'

/** Human-readable action description from tool name. */
function describeAction(item: DexActivityItem): string {
  const tool = item.tool_name?.replace(/_/g, ' ') ?? 'unknown action'
  const entity = item.entity_type ? ` on ${item.entity_type.replace(/_/g, ' ')}` : ''
  return `${tool}${entity}`
}

/** Time-ago formatter. */
function timeAgo(iso: string): string {
  const sec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (sec < 60) return `${sec}s ago`
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`
  return `${Math.floor(sec / 86400)}d ago`
}

interface Props {
  selectedProjectId?: string | null
}

export function ActivityTab({ selectedProjectId }: Props) {
  const [agentFilter, setAgentFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [limit, setLimit] = useState(50)
  const [groupByProject, setGroupByProject] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['dex-activity', selectedProjectId, agentFilter, statusFilter, limit],
    queryFn: () => getActivity({
      project_id: selectedProjectId ?? undefined,
      agent: agentFilter || undefined,
      status: statusFilter || undefined,
      limit,
    }),
    refetchInterval: 10_000,
  })

  const items = data?.activity ?? []

  // Infinite scroll — load more when bottom is visible
  const loadMore = useCallback(() => {
    if (items.length >= limit && !isFetching) setLimit(prev => prev + 50)
  }, [items.length, limit, isFetching])

  useEffect(() => {
    const el = bottomRef.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) loadMore()
    }, { threshold: 0.1 })
    observer.observe(el)
    return () => observer.disconnect()
  }, [loadMore])

  // Group by project if toggled
  const grouped = groupByProject
    ? items.reduce<Record<string, DexActivityItem[]>>((acc, item) => {
        const key = item.project_id ?? 'No project'
        ;(acc[key] ??= []).push(item)
        return acc
      }, {})
    : null

  return (
    <div className="space-y-3">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={agentFilter}
          onChange={e => setAgentFilter(e.target.value)}
          className="text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary min-h-[28px]"
        >
          <option value="">All agents</option>
          <option value="ceo">CEO</option>
          <option value="dex">Dex</option>
          {['rift', 'nova', 'knox', 'stitch', 'stride', 'echo'].map(a => (
            <option key={a} value={`sub-agent:${a}`}>{a}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary min-h-[28px]"
        >
          <option value="">All statuses</option>
          <option value="ok">Succeeded</option>
          <option value="failed">Failed</option>
        </select>
        <label className="flex items-center gap-1.5 text-[10px] text-text-tertiary ml-auto cursor-pointer">
          <input
            type="checkbox"
            checked={groupByProject}
            onChange={e => setGroupByProject(e.target.checked)}
            className="rounded border-border"
          />
          Group by project
        </label>
      </div>

      {/* Activity list */}
      {isLoading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <p className="text-xs text-text-tertiary text-center py-8">No activity yet</p>
      ) : grouped ? (
        Object.entries(grouped).map(([projectId, groupItems]) => (
          <div key={projectId} className="space-y-1">
            <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider pt-2">
              {projectId === 'No project' ? 'Global' : projectId.slice(0, 8)}
            </p>
            {groupItems.map(item => <ActivityRow key={item.id} item={item} />)}
          </div>
        ))
      ) : (
        items.map(item => <ActivityRow key={item.id} item={item} />)
      )}

      {/* Infinite scroll sentinel */}
      <div ref={bottomRef} className="h-1" />
      {isFetching && items.length > 0 && (
        <div className="flex items-center justify-center py-2">
          <Loader2 className="w-3 h-3 text-text-tertiary animate-spin" />
        </div>
      )}
    </div>
  )
}

/** Single activity row — compact, expandable. */
function ActivityRow({ item }: { item: DexActivityItem }) {
  const [expanded, setExpanded] = useState(false)
  const agentKey = item.actor?.replace('sub-agent:', '') ?? 'dex'

  return (
    <button
      type="button"
      onClick={() => setExpanded(!expanded)}
      className={cn(
        'w-full text-left rounded-md px-2.5 py-2 transition-colors hover:bg-bg-tertiary/50',
        !item.ok && 'border-l-2 border-accent-red'
      )}
    >
      <div className="flex items-start gap-2">
        <AgentIcon agent={agentKey} className="w-4 h-4 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-primary truncate">{describeAction(item)}</span>
            <span className="text-[10px] text-text-tertiary shrink-0">{timeAgo(item.timestamp)}</span>
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="text-[10px] text-text-tertiary">{item.actor}</span>
            {item.ok ? (
              <CheckCircle className="w-3 h-3 text-accent-green" />
            ) : item.error ? (
              <XCircle className="w-3 h-3 text-accent-red" />
            ) : (
              <Clock className="w-3 h-3 text-accent-amber" />
            )}
          </div>
        </div>
      </div>

      {expanded && (
        <div className="mt-2 ml-6 text-[10px] space-y-1">
          {item.error && <p className="text-accent-red">Error: {item.error}</p>}
          {item.input_json && (
            <details className="text-text-tertiary">
              <summary className="cursor-pointer hover:text-text-secondary">Input</summary>
              <pre className="mt-1 p-2 bg-bg-tertiary rounded text-[9px] overflow-x-auto max-h-32">
                {JSON.stringify(JSON.parse(item.input_json), null, 2)}
              </pre>
            </details>
          )}
          {item.output_json && (
            <details className="text-text-tertiary">
              <summary className="cursor-pointer hover:text-text-secondary">Output</summary>
              <pre className="mt-1 p-2 bg-bg-tertiary rounded text-[9px] overflow-x-auto max-h-32">
                {JSON.stringify(JSON.parse(item.output_json), null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}
    </button>
  )
}
