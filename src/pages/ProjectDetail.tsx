/**
 * Project Detail — per-project view with stage pipeline, brief, and tabs.
 */
import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { PageContainer } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import {
  ArrowLeft, FileText, ListTodo, Activity, DollarSign,
  CheckCircle2, Clock, AlertTriangle,
} from 'lucide-react'
import { getProjectDetail } from '@/services/ProjectService'
import type { StageDefinition } from '@/services/ProjectService'
import { cn } from '@/lib/utils'
import { renderAssistantMarkdown } from '@/ui/markdown'

const STATUS_CONFIG: Record<string, { label: string; variant: 'success' | 'error' | 'warning' | 'default' }> = {
  active: { label: 'Active', variant: 'success' },
  awaiting_approval: { label: 'Awaiting Approval', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'error' },
  paused: { label: 'Paused', variant: 'default' },
  archived: { label: 'Archived', variant: 'default' },
}

// ─── Stage Pipeline (detail view — larger, more info) ────────────────────

function StagePipelineDetail({ currentStage, stages }: { currentStage: string; stages: StageDefinition[] }) {
  const currentIdx = stages.findIndex(s => s.key === currentStage)

  return (
    <div className="flex items-center gap-1 overflow-x-auto py-2">
      {stages.map((stage, i) => {
        const isCurrent = i === currentIdx
        const isCompleted = i < currentIdx
        const isFuture = i > currentIdx

        return (
          <div key={stage.key} className="flex items-center shrink-0">
            <div
              className={cn(
                'flex flex-col items-center gap-1 px-3 py-2 rounded-lg text-center min-w-[60px] transition-all',
                isCurrent && 'bg-accent-cyan/15 border border-accent-cyan/40 shadow-[0_0_12px_rgba(0,255,255,0.2)]',
                isCompleted && 'bg-accent-green/10 border border-accent-green/20',
                isFuture && 'border border-border/50',
              )}
            >
              <span className="text-xl">{stage.emoji}</span>
              <span className={cn(
                'text-[10px] font-medium',
                isCurrent && 'text-accent-cyan',
                isCompleted && 'text-accent-green',
                isFuture && 'text-text-tertiary/50',
              )}>
                {stage.label}
              </span>
              {isCompleted && <CheckCircle2 className="w-3 h-3 text-accent-green" />}
              {isCurrent && <div className="w-1.5 h-1.5 rounded-full bg-accent-cyan animate-pulse" />}
            </div>
            {i < stages.length - 1 && (
              <div className={cn(
                'w-4 h-px mx-0.5',
                i < currentIdx ? 'bg-accent-green/50' : 'bg-border/50',
              )} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── Brief Tab ──────────────────────────────────────────────────────────

function BriefTab({ brief }: { brief: any }) {
  if (!brief) {
    return (
      <Card className="p-6 text-center">
        <FileText className="w-8 h-8 text-text-tertiary mx-auto mb-2" />
        <p className="text-sm text-text-secondary">No brief attached to this project</p>
      </Card>
    )
  }

  const content = brief.content

  return (
    <div className="space-y-4">
      {/* Description */}
      {content.description && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Description</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-text-secondary leading-relaxed">{content.description}</p>
          </CardContent>
        </Card>
      )}

      {/* Problem */}
      {content.problem && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Problem</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-text-secondary">{content.problem}</p>
          </CardContent>
        </Card>
      )}

      {/* Target Users */}
      {content.targetUsers && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Target Users</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-text-secondary">{content.targetUsers}</p>
          </CardContent>
        </Card>
      )}

      {/* Features */}
      {content.features && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Features</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {content.features.must?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-accent-red mb-1">Must Have</p>
                <ul className="space-y-1">
                  {content.features.must.map((f: string, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                      <span className="text-accent-red mt-0.5">●</span>{f}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {content.features.should?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-accent-yellow mb-1">Should Have</p>
                <ul className="space-y-1">
                  {content.features.should.map((f: string, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                      <span className="text-accent-yellow mt-0.5">●</span>{f}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {content.features.could?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-accent-cyan mb-1">Could Have</p>
                <ul className="space-y-1">
                  {content.features.could.map((f: string, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                      <span className="text-accent-cyan mt-0.5">●</span>{f}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tech + Constraints side-by-side */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {content.techStack && (
          <Card>
            <CardHeader><CardTitle className="text-sm">Tech Stack</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-text-secondary whitespace-pre-line">{content.techStack}</p>
            </CardContent>
          </Card>
        )}
        {content.constraints && (
          <Card>
            <CardHeader><CardTitle className="text-sm">Constraints</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-text-secondary whitespace-pre-line">{content.constraints}</p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Risks */}
      {content.risks?.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Risks</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2">
              {content.risks.map((r: any, i: number) => (
                <div key={i} className="flex items-start gap-2">
                  <AlertTriangle className={cn('w-3.5 h-3.5 mt-0.5 shrink-0',
                    r.severity === 'high' ? 'text-accent-red' : r.severity === 'medium' ? 'text-accent-yellow' : 'text-text-tertiary'
                  )} />
                  <div>
                    <p className="text-xs text-text-secondary">{r.text}</p>
                    <p className="text-[10px] text-text-tertiary capitalize">{r.severity} severity</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Success Metrics + Decisions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {content.successMetrics && (
          <Card>
            <CardHeader><CardTitle className="text-sm">Success Metrics</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-text-secondary">{content.successMetrics}</p>
            </CardContent>
          </Card>
        )}
        {content.decisions?.length > 0 && (
          <Card>
            <CardHeader><CardTitle className="text-sm">Decisions</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {content.decisions.map((d: any, i: number) => (
                <div key={i} className="border-l-2 border-accent-cyan/30 pl-2">
                  <p className="text-xs text-text-secondary">{d.text}</p>
                  {d.rationale && <p className="text-[10px] text-text-tertiary mt-0.5">{d.rationale}</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}

// ─── Placeholder Tabs ──────────────────────────────────────────────────

function PlaceholderTab({ icon: Icon, title, description }: { icon: any; title: string; description: string }) {
  return (
    <Card className="p-8 text-center">
      <Icon className="w-10 h-10 text-text-tertiary mx-auto mb-3" />
      <p className="text-sm font-medium text-text-secondary">{title}</p>
      <p className="text-xs text-text-tertiary mt-1">{description}</p>
    </Card>
  )
}

// ─── Main Component ──────────────────────────────────────────────────────

type TabKey = 'brief' | 'pipeline' | 'tasks' | 'activity' | 'costs'

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [tab, setTab] = useState<TabKey>('brief')

  const { data, isLoading, error } = useQuery({
    queryKey: ['project-detail', id],
    queryFn: () => getProjectDetail(id!),
    enabled: !!id,
  })

  const project = data?.project
  const stages = data?.stages ?? []
  const statusConfig = STATUS_CONFIG[project?.status ?? 'active'] ?? STATUS_CONFIG.active

  if (isLoading) {
    return (
      <PageContainer>
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-bg-tertiary rounded w-1/3" />
          <div className="h-16 bg-bg-tertiary rounded" />
          <div className="h-64 bg-bg-tertiary rounded" />
        </div>
      </PageContainer>
    )
  }

  if (error || !project) {
    return (
      <PageContainer>
        <Card className="p-8 text-center">
          <p className="text-sm text-accent-red">{error ? (error as Error).message : 'Project not found'}</p>
          <Button variant="secondary" size="sm" onClick={() => navigate('/projects')} className="mt-4">
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Projects
          </Button>
        </Card>
      </PageContainer>
    )
  }

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'brief', label: 'Brief', icon: FileText },
    { key: 'pipeline', label: 'Pipeline', icon: Activity },
    { key: 'tasks', label: 'Tasks', icon: ListTodo },
    { key: 'costs', label: 'Costs', icon: DollarSign },
  ]

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center gap-3 mb-2">
        <button onClick={() => navigate('/projects')} className="text-text-tertiary hover:text-text-primary p-1">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold text-text-primary truncate">{project.name}</h1>
            <Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
          </div>
          <p className="text-xs text-text-tertiary">
            Created {new Date(project.created_at).toLocaleDateString()} · Stage: {stages.find(s => s.key === project.stage)?.label ?? project.stage}
          </p>
        </div>
      </div>

      {/* Stage pipeline */}
      <div className="mb-6 overflow-x-auto">
        <StagePipelineDetail currentStage={project.stage} stages={stages} />
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-bg-tertiary rounded-lg p-1 w-fit overflow-x-auto">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap',
              tab === t.key
                ? 'bg-bg-secondary text-accent-cyan shadow-sm'
                : 'text-text-tertiary hover:text-text-primary'
            )}
          >
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {tab === 'brief' && <BriefTab brief={project.brief} />}
      {tab === 'pipeline' && (
        <PlaceholderTab icon={Activity} title="Pipeline View" description="Detailed stage progression and gate history — coming in Phase 5" />
      )}
      {tab === 'tasks' && (
        <PlaceholderTab icon={ListTodo} title="Tasks" description="Task board with department assignments — coming in Phase 5" />
      )}
      {tab === 'costs' && (
        <PlaceholderTab icon={DollarSign} title="Costs" description="Budget vs. actual spend breakdown — coming in Phase 6" />
      )}
    </PageContainer>
  )
}
