/**
 * @module components/project/settings/GitHubDocsTab
 * GitHub & Documentation tab panel for StageSettingsDialog.
 */
import { useQuery } from '@tanstack/react-query'
import { FileText, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { GitHubSection } from '@/components/project/GitHubSection'
import { getProjectDetail } from '@/services/ProjectService'
import { createTask } from '@/services/TaskService'

/** GitHub settings panel — fetches project data for GitHubSection. */
function GitHubSettingsPanel({ projectId }: { projectId: string }) {
  const { data } = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId),
    staleTime: 10_000,
  })
  const project = data?.project
  return (
    <GitHubSection
      projectId={projectId}
      githubRepo={project?.github_repo ?? null}
      githubPushEnabled={!!project?.github_push_enabled}
      githubPushPending={!!project?.github_push_pending}
      slug={project?.slug ?? ''}
    />
  )
}

/** GitHub & Docs tab content. */
export function GitHubDocsTab({ projectId }: { projectId: string }) {
  return (
    <div className="space-y-4">
      <GitHubSettingsPanel projectId={projectId} />
      <div className="rounded-lg border border-border p-3 space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-accent-cyan" />
          <span className="text-sm font-semibold text-text-primary">Documentation</span>
        </div>
        <p className="text-[11px] text-text-tertiary">
          Create a task to regenerate the project README based on current architecture, brief, and deliverables.
        </p>
        <Button variant="ghost" size="sm" onClick={async () => {
          try {
            await createTask({
              project_id: projectId,
              department_id: 'engineering',
              title: 'Update README',
              description: 'Regenerate README.md based on current project state, architecture docs, and brief.',
              stage: 'maintain',
              priority: 'medium',
              task_type: 'readme',
            })
            alert('README update task created')
          } catch (e: unknown) { alert(e instanceof Error ? e.message : String(e)) }
        }}>
          <RefreshCw className="w-3 h-3 mr-1" /> Create README Update Task
        </Button>
      </div>
    </div>
  )
}
