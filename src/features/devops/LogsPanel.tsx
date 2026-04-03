/**
 * LogsPanel — expandable project service logs panel.
 * @module components/devops/LogsPanel
 */
import { useQuery } from '@tanstack/react-query'
import { Terminal, RefreshCw, Loader2, AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { fetchProjectLogs } from '@/features/devops/DevOpsService'

/** Renders service logs for a project with refresh capability. */
export function LogsPanel({ projectId }: { projectId: string }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['devops-logs', projectId],
    queryFn: () => fetchProjectLogs(projectId),
    staleTime: 10000,
  })

  return (
    <div className="border-t border-border pt-4">
      <div className="flex items-center justify-between mb-2">
        <span className="flex items-center gap-2 text-xs font-medium text-text-secondary uppercase tracking-wide">
          <Terminal className="w-3.5 h-3.5" />
          Service logs
        </span>
        <Button variant="ghost" size="sm" onClick={() => refetch()}>
          <RefreshCw className="w-3 h-3" />
        </Button>
      </div>
      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-text-tertiary py-2">
          <Loader2 className="w-3 h-3 animate-spin" /> Loading...
        </div>
      ) : error ? (
        <div className="flex items-center gap-2 text-xs text-accent-red">
          <AlertCircle className="w-3 h-3" /> Failed to load logs
        </div>
      ) : (
        <pre className="text-xs font-mono text-text-secondary bg-bg-tertiary rounded-lg p-3 max-h-52 overflow-auto whitespace-pre-wrap break-words leading-relaxed">
          {data?.logs || 'No logs available'}
        </pre>
      )}
    </div>
  )
}
