/**
 * Versions tab — version history with change summaries and publish timestamps.
 * Read-only in Phase 4.1; side-by-side diff arrives in Phase 4 Task 03.
 */
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, Badge, EmptyState, ErrorCard, ListSkeleton } from '@/components/ui'
import { getDefinitionVersions } from '@/services/OsDefinitionService'
import type { OsDefinitionVersion } from '@/services/OsDefinitionService'

interface VersionsTabProps {
  definitionId: string
  currentVersionId: string | null
}

export function VersionsTab({ definitionId, currentVersionId }: VersionsTabProps) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-definition-versions', definitionId],
    queryFn: () => getDefinitionVersions(definitionId),
  })

  return (
    <Card>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="p-4"><ListSkeleton rows={3} /></div>
        ) : error ? (
          <div className="p-4"><ErrorCard error={error as Error} /></div>
        ) : !data || data.versions.length === 0 ? (
          <EmptyState message="No versions yet" />
        ) : (
          <ul data-testid="versions-list">
            {data.versions.map((v) => (
              <VersionRow
                key={v.id}
                version={v}
                isCurrent={v.id === currentVersionId}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

interface VersionRowProps {
  version: OsDefinitionVersion
  isCurrent: boolean
}

function VersionRow({ version, isCurrent }: VersionRowProps) {
  const isDraft = version.published_at == null
  return (
    <li className="px-4 py-3 border-b border-border/60 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-sm font-semibold text-text-primary">v{version.version_number}</span>
            {isCurrent && <Badge variant="success" dot>current</Badge>}
            {isDraft && <Badge variant="warning">draft</Badge>}
          </div>
          {version.change_summary && (
            <p className="text-xs text-text-secondary">{version.change_summary}</p>
          )}
          <p className="text-xs text-text-tertiary mt-1">
            {version.created_by ?? 'unknown'} · {version.published_at ? formatDate(version.published_at) : 'not published'}
          </p>
        </div>
      </div>
    </li>
  )
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return iso
  }
}
