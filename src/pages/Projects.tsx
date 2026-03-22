/**
 * Projects — pipeline view showing all projects with stage progression.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import { FolderKanban, ChevronRight, Filter, WifiOff } from 'lucide-react'
import { listPipelineProjects } from '@/services/ProjectService'
import type { PipelineProject, StageDefinition } from '@/services/ProjectService'
import { cn } from '@/lib/utils'

const STATUS_CONFIG: Record<string, { label: string; variant: 'success' | 'error' | 'warning' | 'cyan' | 'purple' | 'default' }> = {
  active: { label: 'Active', variant: 'success' },
  awaiting_approval: { label: 'Awaiting Approval', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'error' },
  paused: { label: 'Paused', variant: 'default' },
  archived: { label: 'Archived', variant: 'default' },
}

function StagePipeline({ currentStage, stages }: { currentStage: string; stages: StageDefinition[] }) {
  const currentIdx = stages.findIndex(s => s.key === currentStage)

  return (
    <div className="flex items-center gap-0.5 overflow-x-auto">
      {stages.map((stage, i) => {
        const isCurrent = i === currentIdx
        const isCompleted = i < currentIdx
        const isFuture = i > currentIdx

        return (
          <div key={stage.key} className="flex items-center shrink-0">
            <div
              className={cn(
                'flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium transition-all',
                isCurrent && 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/40 shadow-[0_0_8px_rgba(0,255,255,0.15)]',
                isCompleted && 'bg-accent-green/10 text-accent-green',
                isFuture && 'text-text-tertiary/50',
              )}
            >
              <span>{stage.emoji}</span>
              {(isCurrent || isCompleted) && <span className="hidden sm:inline">{stage.label}</span>}
            </div>
            {i < stages.length - 1 && (
              <div className={cn(
                'w-3 h-px mx-0.5',
                i < currentIdx ? 'bg-accent-green/40' : 'bg-border',
              )} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function ProjectCard({ project, stages }: { project: PipelineProject; stages: StageDefinition[] }) {
  const navigate = useNavigate()
  const statusConfig = STATUS_CONFIG[project.status] ?? STATUS_CONFIG.active
  const stageInfo = stages.find(s => s.key === project.stage)
  const updatedDate = new Date(project.updated_at).toLocaleDateString()

  return (
    <Card
      className="cursor-pointer hover:border-accent-cyan/30 transition-colors"
      onClick={() => navigate(`/projects/${project.id}`)}
    >
      <CardContent className="py-4 space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-bg-tertiary rounded-lg shrink-0">
              <span className="text-lg">{stageInfo?.emoji ?? '📁'}</span>
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-text-primary truncate">{project.name}</h3>
              <p className="text-xs text-text-tertiary mt-0.5">Updated {updatedDate}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
            <ChevronRight className="w-4 h-4 text-text-tertiary" />
          </div>
        </div>

        {/* Stage pipeline */}
        <StagePipeline currentStage={project.stage} stages={stages} />

        {/* Stats row */}
        {(project.token_budget || project.token_spent > 0) && (
          <div className="flex items-center gap-4 text-xs text-text-tertiary">
            {project.token_spent > 0 && <span>{project.token_spent.toLocaleString()} tokens spent</span>}
            {project.token_budget && (
              <span>Budget: {project.token_budget.toLocaleString()}</span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default function Projects() {
  const [stageFilter, setStageFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<string>('all')

  const { data, isLoading, error } = useQuery({
    queryKey: ['pipeline-projects'],
    queryFn: listPipelineProjects,
    refetchInterval: 30000,
  })

  const projects = data?.projects ?? []
  const stages = data?.stages ?? []

  const filtered = projects.filter(p => {
    if (stageFilter !== 'all' && p.stage !== stageFilter) return false
    if (statusFilter !== 'all' && p.status !== statusFilter) return false
    return true
  })

  return (
    <PageContainer>
      <PageHeader
        title="Projects"
        description={isLoading ? 'Loading…' : `${projects.length} project${projects.length !== 1 ? 's' : ''} in pipeline`}
      />

      {/* Filters */}
      {stages.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-6">
          <Filter className="w-4 h-4 text-text-tertiary" />
          <select
            value={stageFilter}
            onChange={e => setStageFilter(e.target.value)}
            className="bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary focus:outline-none focus:border-accent-cyan"
          >
            <option value="all">All stages</option>
            {stages.map(s => (
              <option key={s.key} value={s.key}>{s.emoji} {s.label}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary focus:outline-none focus:border-accent-cyan"
          >
            <option value="all">All statuses</option>
            {Object.entries(STATUS_CONFIG).map(([key, config]) => (
              <option key={key} value={key}>{config.label}</option>
            ))}
          </select>
        </div>
      )}

      {/* Content */}
      {error ? (
        <Card>
          <CardContent className="py-10 text-center">
            <WifiOff className="w-8 h-8 text-accent-red mx-auto mb-3" />
            <p className="text-sm text-accent-red">Failed to load projects</p>
            <p className="text-xs text-text-tertiary mt-1">{(error as Error).message}</p>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <div className="space-y-4">
          {[0, 1, 2].map(i => (
            <Card key={i} className="animate-pulse"><CardContent className="py-16" /></Card>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <FolderKanban className="w-10 h-10 text-text-tertiary mx-auto mb-3" />
            <p className="text-sm text-text-secondary font-medium">
              {projects.length === 0 ? 'No projects yet' : 'No projects match filters'}
            </p>
            <p className="text-xs text-text-tertiary mt-1">
              {projects.length === 0
                ? 'Approve a brief from the Ideas Lab to create your first project'
                : 'Try adjusting your filters'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map(project => (
            <ProjectCard key={project.id} project={project} stages={stages} />
          ))}
        </div>
      )}
    </PageContainer>
  )
}
