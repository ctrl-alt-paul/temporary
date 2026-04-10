/**
 * Workflow Versions tab — version history across all members of the
 * workflow, newest first. Each row is expandable to show the version's
 * content body (fetched on demand).
 *
 * Pass 2 polish.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Card, CardContent, EmptyState, ErrorCard, ListSkeleton, Badge } from '@/components/ui'
import { getWorkflowVersions } from '@/services/OsWorkflowService'
import { getDefinitionVersions } from '@/services/OsDefinitionService'
import type { WorkflowVersionEntry } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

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
  const [expanded, setExpanded] = useState(false)
  const isPublished = !!version.published_at

  // Fetch the definition's version list to get the content_body for this specific version.
  // Cached by react-query so repeated expands for the same definition are instant.
  const versionsQuery = useQuery({
    queryKey: ['os-definition-versions', version.definition_id],
    queryFn: () => getDefinitionVersions(version.definition_id),
    enabled: expanded,
  })

  const content = versionsQuery.data?.versions.find(
    (v) => v.id === version.version_id,
  )?.content_body

  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={cn(
          'w-full flex items-center gap-3 px-4 py-3 text-left transition-colors',
          'hover:bg-bg-tertiary/50',
        )}
      >
        <div className="w-4 shrink-0 text-text-tertiary">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </div>
        <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
          <Badge variant={isPublished ? 'success' : 'warning'} dot>
            {isPublished ? 'published' : 'draft'}
          </Badge>
          <span className="text-xs text-text-secondary font-medium tabular-nums">v{version.version_number}</span>
          <span className="text-[11px] text-accent-cyan font-medium">{version.member_title}</span>
          <span className="text-[11px] text-text-tertiary font-mono">{version.member_key}</span>
        </div>
        <span className="text-[11px] text-text-tertiary tabular-nums shrink-0">{formatDate(version.created_at)}</span>
      </button>

      {expanded && (
        <div className="border-t border-border/40 px-4 py-3 bg-bg-primary ml-7">
          {version.change_summary && (
            <p className="text-xs text-text-secondary mb-2">{version.change_summary}</p>
          )}
          {version.created_by && (
            <p className="text-[11px] text-text-tertiary mb-2">by {version.created_by}</p>
          )}
          {versionsQuery.isLoading && (
            <p className="text-xs text-text-tertiary">Loading content…</p>
          )}
          {versionsQuery.error && (
            <p className="text-xs text-accent-red">Failed to load: {(versionsQuery.error as Error).message}</p>
          )}
          {content != null ? (
            <pre className="text-[11px] font-mono text-text-secondary whitespace-pre-wrap max-h-96 overflow-auto rounded-md bg-bg-tertiary/30 p-3">
              {content}
            </pre>
          ) : versionsQuery.data && !versionsQuery.isLoading ? (
            <p className="text-xs text-text-tertiary">Content not available for this version.</p>
          ) : null}
        </div>
      )}
    </div>
  )
}

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}
