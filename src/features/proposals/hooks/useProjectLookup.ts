/**
 * Shared lookup hook — maps project_id → project name for the target-project
 * badge on ProposalCard / ProposalDetail. Uses react-query so concurrent
 * cards share one fetch. Falls back to "Project (deleted)" when the id no
 * longer resolves.
 *
 * Slice 05.6 §5b (§10 §6.5).
 */
import { useQuery } from '@tanstack/react-query'
import { listPipelineProjects } from '@/services/ProjectService'

export function useProjectLookup() {
  const { data } = useQuery({
    queryKey: ['pipeline-projects', 'lookup'],
    queryFn: listPipelineProjects,
    staleTime: 5 * 60 * 1000, // 5 min — names change rarely
  })

  return {
    /** Resolve a project_id to a display name. Null id returns null. */
    getName(id: string | null | undefined): string | null {
      if (!id) return null
      const match = data?.projects.find(p => p.id === id)
      return match?.name ?? 'Project (deleted)'
    },
    isLoading: !data,
  }
}
