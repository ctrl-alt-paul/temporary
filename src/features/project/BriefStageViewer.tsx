/**
 * BriefStageViewer — tabbed brief version viewer with version selection.
 * @module components/project/BriefStageViewer
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getBriefVersions } from '@/services/ProjectChatService'
import { BriefVersionCard } from './BriefVersionCard'

/**
 * Fetches all brief versions for a project and displays them in a tabbed viewer.
 * Falls back to the Ideas Lab brief if no project versions exist.
 */
export function BriefStageViewer({ projectId, brief }: { projectId: string; brief: any }) {
  const [activeVersion, setActiveVersion] = useState<number | null>(null)

  const briefsQuery = useQuery({
    queryKey: ['brief-versions', projectId],
    queryFn: async () => {
      try {
        const briefs = await getBriefVersions(projectId)
        return briefs.map((b: any) => ({
          ...b,
          content: typeof b.content_json === 'string' ? JSON.parse(b.content_json) : b.content_json,
        }))
      } catch { return [] }
    },
    enabled: !!projectId,
  })

  const versions = briefsQuery.data || []
  const allBriefs = versions.length > 0 ? versions : (brief ? [brief] : [])

  const selected = activeVersion !== null
    ? allBriefs.find((b: any) => b.version === activeVersion)
    : allBriefs[0]

  if (allBriefs.length === 0) {
    return (
      <div className="py-8 text-center">
        <FileText className="w-8 h-8 text-text-tertiary mx-auto mb-2" />
        <p className="text-xs text-text-tertiary">No brief attached</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {allBriefs.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {allBriefs.map((b: any) => (
            <button
              key={b.id || b.version}
              onClick={() => setActiveVersion(b.version)}
              className={cn(
                'px-2.5 py-1 rounded-md text-[10px] font-medium border transition-all shrink-0',
                (selected?.version === b.version)
                  ? 'border-accent-purple/50 bg-accent-purple/15 text-accent-purple'
                  : 'border-border bg-bg-tertiary text-text-tertiary hover:text-text-secondary hover:border-border/80'
              )}
            >
              v{b.version}
              {b.version === allBriefs[0]?.version && (
                <span className="ml-1 text-[9px] opacity-60">latest</span>
              )}
            </button>
          ))}
        </div>
      )}

      {selected && <BriefVersionCard brief={selected} />}
    </div>
  )
}
