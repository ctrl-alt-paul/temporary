/**
 * Dex mini activity feed — shows last 5 Dex actions for a project.
 * Embedded in the project detail page as an integration hook.
 * Spec: docs/dex/10n-integration-hooks.md §2
 * @module features/dex/components/DexMiniActivity
 */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Activity } from 'lucide-react'
import { Card, CardContent } from '@/components/ui'
import { getActivity } from '@/services/DexHqService'

interface Props {
  projectId: string
}

/** Compact Dex activity card for project detail page. */
export function DexMiniActivity({ projectId }: Props) {
  const { data } = useQuery({
    queryKey: ['dex-activity-mini', projectId],
    queryFn: () => getActivity({ project_id: projectId, limit: 5 }),
    staleTime: 30_000,
  })

  const rawActivity = data?.activity as unknown
  const items: { id: string; timestamp?: string; message?: string; actor?: string; tool_name?: string }[] =
    Array.isArray(rawActivity) ? rawActivity : ((rawActivity as { items?: unknown[] })?.items ?? []) as typeof items

  if (items.length === 0) return null

  return (
    <Card className="mt-4">
      <CardContent className="p-3">
        <div className="flex items-center gap-2 mb-2">
          <Activity className="w-3.5 h-3.5 text-accent-cyan" />
          <h3 className="text-xs font-semibold text-text-primary">Dex Activity</h3>
        </div>
        <div className="space-y-1.5">
          {items.map(item => (
            <div key={item.id} className="flex items-center gap-2 text-[10px]">
              <span className="text-text-tertiary shrink-0">
                {item.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
              </span>
              <span className="text-text-secondary truncate">
                {item.message || item.tool_name?.replace(/_/g, ' ') || 'action'}
              </span>
            </div>
          ))}
        </div>
        <Link to={`/dex?project=${projectId}`} className="block mt-2 text-[10px] text-accent-cyan hover:text-accent-cyan/80">
          View all in Dex HQ →
        </Link>
      </CardContent>
    </Card>
  )
}

/** Dex mode badge for project header. */
export function DexModeBadge({ mode }: { mode: string }) {
  const colors: Record<string, string> = {
    manual: 'text-text-tertiary bg-bg-tertiary',
    supervised: 'text-accent-amber bg-accent-amber/10',
    autonomous: 'text-accent-cyan bg-accent-cyan/10',
    continuous: 'text-accent-green bg-accent-green/10',
  }

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${colors[mode] || colors.manual}`}>
      Dex: {mode}
    </span>
  )
}
