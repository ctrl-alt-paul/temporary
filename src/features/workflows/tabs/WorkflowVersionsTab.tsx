/**
 * Workflow Versions tab — version history across all members of the
 * workflow, newest first. Each row shows which member it belongs to,
 * version number, change summary, and publish status.
 *
 * Pass 2.4 of the visual-parity sweep.
 */
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, EmptyState, ErrorCard, ListSkeleton, Badge } from '@/components/ui'
import { getWorkflowVersions } from '@/services/OsWorkflowService'
import type { WorkflowVersionEntry } from '@/services/OsWorkflowService'

interface Props { workflowId: string }

export function WorkflowVersionsTab({ workflowId }: Props) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-workflow-versions', workflowId],
    queryFn: () => getWorkflowVersions(workflowId),
  })

  if (isLoading) return <Card><CardContent className="p-4"><ListSkeleton rows={4} /></CardContent></Card>
  if (error) return <ErrorCard error={error as Error} />
  if (!data || data.versions.length === 0) {
    return <EmptyState message="No version history yet" description="Versions appear here after the first import." />
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-text-tertiary">
        <span className="text-text-secondary font-medium tabular-nums">{data.total_versions}</span> version{data.total_versions !== 1 ? 's' : ''} across all members
      </p>
      <Card>
        <CardContent className="p-0 divide-y divide-border/60">
          {data.versions.map((v) => (
            <VersionRow key={v.version_id} version={v} />
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

function VersionRow({ version }: { version: WorkflowVersionEntry }) {
  const isPublished = !!version.published_at
  return (
    <div className="px-4 py-3 space-y-1">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant={isPublished ? 'success' : 'warning'} dot>
          {isPublished ? 'published' : 'draft'}
        </Badge>
        <span className="text-xs text-text-secondary font-medium">v{version.version_number}</span>
        <span className="text-[11px] text-accent-cyan font-medium">{version.member_title}</span>
        <span className="text-[11px] text-text-tertiary font-mono">{version.member_key}</span>
        <span className="text-[11px] text-text-tertiary ml-auto tabular-nums">{formatDate(version.created_at)}</span>
      </div>
      {version.change_summary && (
        <p className="text-xs text-text-secondary">{version.change_summary}</p>
      )}
      {version.created_by && (
        <p className="text-[11px] text-text-tertiary">by {version.created_by}</p>
      )}
    </div>
  )
}

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}
