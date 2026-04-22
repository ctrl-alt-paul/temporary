/**
 * Integrations pill — GitHub repo config + README task button + here.now
 * publishing placeholder. Lifts GitHubDocsTab content.
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §6.
 * @module features/project/settings/sections/IntegrationsSection
 */
import { useQuery } from '@tanstack/react-query'
import { FileText, Loader2, RefreshCw, Rocket } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { GitHubSection } from '@/features/project/GitHubSection'
import { getProjectDetail } from '@/services/ProjectService'
import { createTask } from '@/services/TaskService'

interface Props {
  projectId: string
}

export function IntegrationsSection({ projectId }: Props) {
  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId),
    staleTime: 10_000,
  })

  if (projectQuery.isLoading || !projectQuery.data?.project) {
    return (
      <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading…</span>
      </div>
    )
  }

  const project = projectQuery.data.project

  const handleReadmeTask = async () => {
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
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-4">
      <GitHubSection
        projectId={projectId}
        githubRepo={project.github_repo ?? null}
        githubPushEnabled={!!project.github_push_enabled}
        githubPushPending={!!project.github_push_pending}
        slug={project.slug ?? ''}
      />

      <div className="rounded-lg border border-border p-3 space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-accent-cyan" />
          <span className="text-sm font-semibold text-text-primary">Docs</span>
        </div>
        <p className="text-[11px] text-text-tertiary leading-relaxed">
          Create an engineering task to regenerate the project README from current architecture, brief,
          and deliverables. Useful when docs drift.
        </p>
        <Button variant="ghost" size="sm" onClick={handleReadmeTask}>
          <RefreshCw className="w-3 h-3 mr-1" />
          Create README Update Task
        </Button>
      </div>

      <div className="rounded-lg border border-border/50 p-3 space-y-2 opacity-60">
        <div className="flex items-center gap-2">
          <Rocket className="w-4 h-4 text-accent-amber" />
          <span className="text-sm font-semibold text-text-primary">Publishing</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent-amber/10 text-accent-amber border border-accent-amber/30">
            Phase 3 (#003)
          </span>
        </div>
        <p className="text-[10px] text-text-tertiary leading-relaxed">
          Publish static wireframes / docs to a here.now preview URL. The <code>publish_static_site</code>
          {' '}toolbelt tool lands in a dedicated Phase 3 slice; the pill surface is reserved.
        </p>
      </div>
    </div>
  )
}
