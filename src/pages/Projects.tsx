/**
 * Projects — pipeline view showing all projects with stage progression.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent } from '@/components/ui'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { FolderKanban, Lightbulb, WifiOff, Download } from 'lucide-react'
import { ImportProjectModal } from '@/components/project/ImportProjectModal'
import { listPipelineProjects } from '@/services/ProjectService'
import type { PipelineProject, StageDefinition } from '@/services/ProjectService'
import { cn } from '@/lib/utils'

const STATUS_CONFIG: Record<string, { label: string; variant: 'success' | 'error' | 'warning' | 'cyan' | 'purple' | 'default' }> = {
  active: { label: 'Active', variant: 'success' },
  awaiting_approval: { label: 'Awaiting', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'error' },
  paused: { label: 'Paused', variant: 'default' },
  archived: { label: 'Archived', variant: 'default' },
}

// ─── Stage Pipeline (compact) ────────────────────────────────────────────

function StagePipeline({ currentStage, stages }: { currentStage: string; stages: StageDefinition[] }) {
  const currentIdx = stages.findIndex(s => s.key === currentStage)

  return (
    <div className="flex items-center gap-px overflow-x-auto scrollbar-none">
      {stages.map((stage, i) => {
        const isCurrent = i === currentIdx
        const isCompleted = i < currentIdx

        return (
          <div key={stage.key} className="flex items-center shrink-0">
            <div className={cn(
              'flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] transition-all',
              isCurrent && 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30',
              isCompleted && 'text-accent-green',
              !isCurrent && !isCompleted && 'text-text-tertiary/30',
            )}>
              <span className="text-sm">{stage.emoji}</span>
              {isCurrent && <span className="hidden sm:inline font-medium">{stage.label}</span>}
            </div>
            {i < stages.length - 1 && (
              <div className={cn(
                'w-2 sm:w-3 h-px mx-px',
                i < currentIdx ? 'bg-accent-green/40' : 'bg-border/30',
              )} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── Filter Pills ────────────────────────────────────────────────────────

function FilterPill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'px-3 py-1 rounded-full text-xs font-medium transition-all whitespace-nowrap',
        active
          ? 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30'
          : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary hover:bg-bg-tertiary/80',
      )}
    >
      {label}
    </button>
  )
}

// ─── Project Card ────────────────────────────────────────────────────────

function ProjectCard({ project, stages }: { project: PipelineProject; stages: StageDefinition[] }) {
  const navigate = useNavigate()
  const statusConfig = STATUS_CONFIG[project.status] ?? STATUS_CONFIG.active
  const stageInfo = stages.find(s => s.key === project.stage)

  // Time since last update
  const updatedMs = Date.now() - new Date(project.updated_at).getTime()
  const updatedDays = Math.floor(updatedMs / 86400000)
  const updatedLabel = updatedDays === 0 ? 'Today' : updatedDays === 1 ? 'Yesterday' : `${updatedDays}d ago`

  return (
    <button
      type="button"
      onClick={() => navigate(`/projects/${project.id}`)}
      className="w-full text-left rounded-xl border border-border bg-bg-secondary p-4 transition-all hover:border-accent-cyan/30 hover:shadow-lg hover:scale-[1.01] active:scale-[0.99]"
    >
      {/* Top row: emoji + name + status */}
      <div className="flex items-center gap-3 mb-3">
        <div className="p-2 bg-bg-tertiary rounded-lg shrink-0">
          <span className="text-lg leading-none">{stageInfo?.emoji ?? '📁'}</span>
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-text-primary truncate">{project.name}</h3>
          <p className="text-[11px] text-text-tertiary mt-0.5">
            {stageInfo?.label ?? project.stage} · Updated {updatedLabel}
          </p>
        </div>
        <Badge variant={statusConfig.variant} className="shrink-0 text-[10px]">{statusConfig.label}</Badge>
      </div>

      {/* Stage pipeline */}
      <StagePipeline currentStage={project.stage} stages={stages} />

      {/* Token stats */}
      {(project.token_budget || project.token_spent > 0) && (
        <div className="mt-3 pt-2 border-t border-border/50 flex items-center gap-3 text-[11px] text-text-tertiary">
          {project.token_spent > 0 && <span>{project.token_spent.toLocaleString()} tokens</span>}
          {project.token_budget && project.token_spent > 0 && (
            <div className="flex-1 h-1 bg-bg-tertiary rounded-full overflow-hidden max-w-[120px]">
              <div
                className="h-full bg-accent-cyan/50 rounded-full"
                style={{ width: `${Math.min(100, (project.token_spent / project.token_budget) * 100)}%` }}
              />
            </div>
          )}
          {project.token_budget && <span className="ml-auto">Budget: {project.token_budget.toLocaleString()}</span>}
        </div>
      )}
    </button>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────

export default function Projects() {
  const navigate = useNavigate()
  const [stageFilter, setStageFilter] = useState<string>('all')
  const [showImport, setShowImport] = useState(false)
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

  // Only show stage filters that have projects
  const usedStages = [...new Set(projects.map(p => p.stage))]
  const usedStatuses = [...new Set(projects.map(p => p.status))]

  return (
    <PageContainer>
      <div className="flex items-center justify-between mb-2">
        <PageHeader
          title="Projects"
          description={isLoading ? 'Loading…' : `${projects.length} project${projects.length !== 1 ? 's' : ''} in pipeline`}
        />
        <Button variant="primary" size="sm" onClick={() => setShowImport(true)}>
          <Download className="w-3.5 h-3.5 mr-1.5" /> Import Project
        </Button>
      </div>

      <ImportProjectModal
        open={showImport}
        onClose={() => setShowImport(false)}
        onImported={(id) => navigate(`/projects/${id}`)}
      />

      {/* Filter pills — only show when there are projects */}
      {projects.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-5">
          <FilterPill label="All" active={stageFilter === 'all' && statusFilter === 'all'} onClick={() => { setStageFilter('all'); setStatusFilter('all') }} />
          {usedStages.map(sk => {
            const s = stages.find(st => st.key === sk)
            return s ? (
              <FilterPill key={sk} label={`${s.emoji} ${s.label}`} active={stageFilter === sk} onClick={() => setStageFilter(stageFilter === sk ? 'all' : sk)} />
            ) : null
          })}
          {usedStatuses.filter(s => s !== 'active').map(sk => {
            const cfg = STATUS_CONFIG[sk]
            return cfg ? (
              <FilterPill key={sk} label={cfg.label} active={statusFilter === sk} onClick={() => setStatusFilter(statusFilter === sk ? 'all' : sk)} />
            ) : null
          })}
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
        <div className="space-y-3">
          {[0, 1, 2].map(i => (
            <div key={i} className="animate-pulse rounded-xl bg-bg-tertiary h-28" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20">
          <div className="w-16 h-16 rounded-2xl bg-bg-tertiary flex items-center justify-center mb-4">
            <FolderKanban className="w-8 h-8 text-text-tertiary" />
          </div>
          <p className="text-sm font-medium text-text-secondary">
            {projects.length === 0 ? 'No projects yet' : 'No projects match filters'}
          </p>
          <p className="text-xs text-text-tertiary mt-1 text-center max-w-xs">
            {projects.length === 0
              ? 'Approve a brief from the Ideas Lab to create your first project'
              : 'Try adjusting your filters'}
          </p>
          {projects.length === 0 && (
            <Button variant="primary" size="sm" onClick={() => navigate('/ideas')} className="mt-4">
              <Lightbulb className="w-4 h-4 mr-1.5" /> Go to Ideas Lab
            </Button>
          )}
        </div>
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
