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
  ArrowLeft, FileText, ListTodo, Activity, DollarSign, AlertCircle, RefreshCw, Undo2,
  CheckCircle2, AlertTriangle, Target, Users, Cpu,
  ShieldAlert, Trophy, BookOpen, MessageSquare, Plus,
  Play, Eye, Loader2,
} from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { transitionTask, createTask, validateGate, requestGateAdvance, sendBackStage } from '@/services/TaskService'
import { checkBriefStaleness, getActiveAssessment, decideOnItem, updateAssessmentStatus } from '@/services/ImpactService'
import type { ImpactAssessment, BriefStaleness } from '@/services/ImpactService'
import { listDepartments } from '@/services/DepartmentService'
import { getProjectDetail } from '@/services/ProjectService'
import type { StageDefinition } from '@/services/ProjectService'
import { cn } from '@/lib/utils'

const STATUS_CONFIG: Record<string, { label: string; variant: 'success' | 'error' | 'warning' | 'default' }> = {
  active: { label: 'Active', variant: 'success' },
  awaiting_approval: { label: 'Awaiting Approval', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'error' },
  paused: { label: 'Paused', variant: 'default' },
  archived: { label: 'Archived', variant: 'default' },
}

// ─── Stage Pipeline ──────────────────────────────────────────────────────

function StagePipelineDetail({ currentStage, stages }: { currentStage: string; stages: StageDefinition[] }) {
  const currentIdx = stages.findIndex(s => s.key === currentStage)

  return (
    <Card className="p-4">
      <div className="flex items-center gap-0 overflow-x-auto scrollbar-none py-1">
        {stages.map((stage, i) => {
          const isCurrent = i === currentIdx
          const isCompleted = i < currentIdx
          const isFuture = i > currentIdx

          return (
            <div key={stage.key} className="flex items-center shrink-0">
              <div className={cn(
                'flex flex-col items-center gap-1.5 px-2 sm:px-3 py-2 rounded-xl text-center min-w-[48px] sm:min-w-[64px] transition-all',
                isCurrent && 'bg-accent-cyan/10 ring-1 ring-accent-cyan/40 shadow-[0_0_16px_rgba(0,255,255,0.15)]',
                isCompleted && 'bg-accent-green/5',
                isFuture && 'opacity-30',
              )}>
                <span className={cn('text-xl sm:text-2xl', isFuture && 'grayscale')}>{stage.emoji}</span>
                <span className={cn(
                  'text-[9px] sm:text-[10px] font-medium leading-tight',
                  isCurrent && 'text-accent-cyan',
                  isCompleted && 'text-accent-green',
                  isFuture && 'text-text-tertiary',
                )}>
                  {stage.label}
                </span>
                {isCompleted && <CheckCircle2 className="w-3 h-3 text-accent-green" />}
                {isCurrent && <div className="w-2 h-2 rounded-full bg-accent-cyan animate-pulse shadow-[0_0_6px_rgba(0,255,255,0.6)]" />}
              </div>
              {i < stages.length - 1 && (
                <div className={cn(
                  'w-3 sm:w-6 h-px mx-0',
                  i < currentIdx ? 'bg-accent-green/40' : 'bg-border/30',
                )} />
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// ─── Brief Tab ──────────────────────────────────────────────────────────

function BriefTab({ brief }: { brief: any }) {
  if (!brief) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <FileText className="w-10 h-10 text-text-tertiary mb-3" />
        <p className="text-sm text-text-secondary">No brief attached to this project</p>
      </div>
    )
  }

  const c = brief.content
  const generatedDate = c.generatedAt ? new Date(c.generatedAt).toLocaleDateString() : null

  return (
    <div className="space-y-4">
      {/* Brief version header */}
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="purple" className="text-[10px]">v{brief.version}</Badge>
        <Badge variant={brief.status === 'approved' ? 'green' : brief.status === 'draft' ? 'warning' : 'default'} className="text-[10px]">
          {brief.status}
        </Badge>
        {generatedDate && <span className="text-[10px] text-text-tertiary">Generated {generatedDate}</span>}
        {c.completionPct != null && <span className="text-[10px] text-text-tertiary">{c.completionPct}% canvas coverage</span>}
      </div>

      {/* Overview card — description + problem + users combined */}
      {(c.description || c.problem || c.targetUsers) && (
        <Card>
          <CardContent className="py-5 space-y-4">
            {c.description && (
              <div>
                <p className="text-sm text-text-primary leading-relaxed">{c.description}</p>
              </div>
            )}
            {(c.problem || c.targetUsers) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border/50">
                {c.problem && (
                  <div className="flex gap-2.5">
                    <Target className="w-4 h-4 text-accent-red shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-1">Problem</p>
                      <p className="text-xs text-text-secondary leading-relaxed">{c.problem}</p>
                    </div>
                  </div>
                )}
                {c.targetUsers && (
                  <div className="flex gap-2.5">
                    <Users className="w-4 h-4 text-accent-purple shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-1">Target Users</p>
                      <p className="text-xs text-text-secondary leading-relaxed">{c.targetUsers}</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Features */}
      {c.features && (c.features.must?.length > 0 || c.features.should?.length > 0 || c.features.could?.length > 0) && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Features</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {[
              { items: c.features.must, label: 'Must Have', colour: 'text-accent-red', dot: 'bg-accent-red' },
              { items: c.features.should, label: 'Should Have', colour: 'text-accent-yellow', dot: 'bg-accent-yellow' },
              { items: c.features.could, label: 'Could Have', colour: 'text-accent-cyan', dot: 'bg-accent-cyan' },
            ].filter(g => g.items?.length > 0).map(group => (
              <div key={group.label}>
                <p className={cn('text-[10px] font-semibold uppercase tracking-wider mb-2', group.colour)}>{group.label}</p>
                <div className="space-y-1.5">
                  {group.items.map((f: string, i: number) => (
                    <div key={i} className="flex items-start gap-2.5 text-xs text-text-secondary">
                      <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0', group.dot)} />
                      <span>{f}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Tech + Constraints + Risks in a responsive grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {c.techStack && (
          <Card className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Cpu className="w-4 h-4 text-accent-cyan" />
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold">Tech Stack</p>
            </div>
            <p className="text-xs text-text-secondary whitespace-pre-line leading-relaxed">{c.techStack}</p>
          </Card>
        )}
        {c.constraints && (
          <Card className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <ShieldAlert className="w-4 h-4 text-accent-yellow" />
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold">Constraints</p>
            </div>
            <p className="text-xs text-text-secondary whitespace-pre-line leading-relaxed">{c.constraints}</p>
          </Card>
        )}
        {c.risks?.length > 0 && (
          <Card className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="w-4 h-4 text-accent-red" />
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold">Risks</p>
            </div>
            <div className="space-y-2">
              {c.risks.map((r: any, i: number) => (
                <div key={i} className="flex items-start gap-2">
                  <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
                    r.severity === 'high' ? 'bg-accent-red' : r.severity === 'medium' ? 'bg-accent-yellow' : 'bg-text-tertiary'
                  )} />
                  <div>
                    <p className="text-xs text-text-secondary">{r.text}</p>
                    <p className="text-[10px] text-text-tertiary capitalize">{r.severity}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Success Metrics + Decisions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {c.successMetrics && (
          <Card className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Trophy className="w-4 h-4 text-accent-green" />
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold">Success Metrics</p>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">{c.successMetrics}</p>
          </Card>
        )}
        {c.decisions?.length > 0 && (
          <Card className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <BookOpen className="w-4 h-4 text-accent-cyan" />
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold">Decisions</p>
            </div>
            <div className="space-y-2.5">
              {c.decisions.map((d: any, i: number) => (
                <div key={i} className="border-l-2 border-accent-cyan/20 pl-2.5">
                  <p className="text-xs text-text-secondary">{d.text}</p>
                  {d.rationale && <p className="text-[10px] text-text-tertiary mt-0.5 italic">{d.rationale}</p>}
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}

// ─── Tasks Tab ────────────────────────────────────────────────────────

const TASK_STATUS_CONFIG: Record<string, { label: string; colour: string; dot: string }> = {
  queued:      { label: 'Queued',      colour: 'text-text-tertiary',  dot: 'bg-text-tertiary' },
  in_progress: { label: 'In Progress', colour: 'text-accent-cyan',    dot: 'bg-accent-cyan' },
  review:      { label: 'In Review',   colour: 'text-accent-yellow',  dot: 'bg-accent-yellow' },
  done:        { label: 'Done',        colour: 'text-accent-green',   dot: 'bg-accent-green' },
  blocked:     { label: 'Blocked',     colour: 'text-accent-red',     dot: 'bg-accent-red' },
}

const TASK_TRANSITIONS: Record<string, { label: string; to: string; icon: any }[]> = {
  queued:       [{ label: 'Start',   to: 'in_progress', icon: Play }],
  in_progress:  [{ label: 'Review',  to: 'review',      icon: Eye }],
  review:       [{ label: 'Done',    to: 'done',        icon: CheckCircle2 }],
  blocked:      [{ label: 'Unblock', to: 'queued',      icon: Activity }],
  done:         [],
}

function ProjectTasksTab({ projectId, projectStage, tasks }: { projectId: string; projectStage: string; tasks: any[] }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: listDepartments,
    staleTime: 60000,
  })

  const transitionMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => transitionTask(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
    },
  })

  // Group by status
  const grouped: Record<string, any[]> = { in_progress: [], review: [], queued: [], blocked: [], done: [] }
  for (const t of tasks) {
    if (grouped[t.status]) grouped[t.status].push(t)
  }
  const orderedStatuses = ['in_progress', 'review', 'queued', 'blocked', 'done']

  if (tasks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="w-14 h-14 rounded-2xl bg-bg-tertiary flex items-center justify-center mb-4">
          <ListTodo className="w-7 h-7 text-text-tertiary" />
        </div>
        <p className="text-sm font-medium text-text-secondary">No tasks yet</p>
        <p className="text-xs text-text-tertiary mt-1 text-center max-w-xs">
          Create tasks from the Tasks page, or they'll be generated when departments start work
        </p>
        <Button variant="primary" size="sm" onClick={() => navigate('/tasks')} className="mt-4">
          <Plus className="w-4 h-4 mr-1.5" /> Go to Tasks Board
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Summary bar */}
      <div className="flex flex-wrap gap-3">
        {orderedStatuses.map(status => {
          const count = grouped[status]?.length ?? 0
          if (count === 0) return null
          const cfg = TASK_STATUS_CONFIG[status]
          return (
            <div key={status} className="flex items-center gap-1.5">
              <div className={cn('w-2 h-2 rounded-full', cfg.dot)} />
              <span className={cn('text-xs font-medium', cfg.colour)}>{count} {cfg.label}</span>
            </div>
          )
        })}
      </div>

      {/* Task list grouped by status */}
      {orderedStatuses.map(status => {
        const statusTasks = grouped[status]
        if (!statusTasks || statusTasks.length === 0) return null
        const cfg = TASK_STATUS_CONFIG[status]
        const transitions = TASK_TRANSITIONS[status] ?? []

        return (
          <div key={status}>
            <p className={cn('text-[10px] font-semibold uppercase tracking-wider mb-2', cfg.colour)}>{cfg.label}</p>
            <div className="space-y-2">
              {statusTasks.map((task: any) => (
                <div key={task.id} className="rounded-lg border border-border bg-bg-secondary p-3 flex items-center gap-3">
                  <div className={cn('w-2 h-2 rounded-full shrink-0', cfg.dot)} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-text-primary truncate">{task.title}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      {task.department_name && <span className="text-[10px] text-text-tertiary">{task.department_name}</span>}
                      <span className="text-[10px] text-text-tertiary/50">{task.stage}</span>
                    </div>
                  </div>
                  {transitions.length > 0 && (
                    <div className="flex gap-1 shrink-0">
                      {transitions.map(t => (
                        <button
                          key={t.to}
                          type="button"
                          onClick={() => transitionMut.mutate({ id: task.id, status: t.to })}
                          disabled={transitionMut.isPending}
                          className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors disabled:opacity-50"
                        >
                          <t.icon className="w-3 h-3" />
                          {t.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── Impact Assessment Banner ─────────────────────────────────────────

const IMPACT_COLOURS: Record<string, { text: string; dot: string }> = {
  none:        { text: 'text-text-tertiary',  dot: 'bg-text-tertiary' },
  minor:       { text: 'text-accent-yellow',  dot: 'bg-accent-yellow' },
  major:       { text: 'text-accent-red',     dot: 'bg-accent-red' },
  invalidated: { text: 'text-accent-red',     dot: 'bg-accent-red' },
}

function ImpactBanner({ assessment, projectId, ideaId }: { assessment: ImpactAssessment; projectId: string; ideaId?: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const decideMut = useMutation({
    mutationFn: ({ itemId, decision, notes }: { itemId: string; decision: string; notes?: string }) =>
      decideOnItem(itemId, decision, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['active-assessment', projectId] })
    },
  })

  const dismissMut = useMutation({
    mutationFn: () => updateAssessmentStatus(assessment.id, 'dismissed'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['active-assessment', projectId] })
    },
  })

  const affectedItems = assessment.items.filter(i => i.impact_level !== 'none')
  const undecidedItems = affectedItems.filter(i => !i.ceo_decision)
  const statusLabel = {
    pending: 'Awaiting Analysis',
    analysing: 'Dex is Analysing…',
    ready: 'Ready for Review',
    reviewed: 'Reviewed',
    dismissed: 'Dismissed',
  }[assessment.status] ?? assessment.status

  const isActionable = assessment.status === 'ready' && undecidedItems.length > 0

  return (
    <Card className="mb-4 border-accent-yellow/30">
      <CardContent className="py-4">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-accent-yellow" />
              <p className="text-sm font-semibold text-text-primary">Impact Assessment</p>
              <Badge variant="warning" className="text-[10px]">{statusLabel}</Badge>
            </div>
            {assessment.summary && (
              <p className="text-xs text-text-secondary mt-1">{assessment.summary}</p>
            )}
          </div>
          {(assessment.status === 'pending' || assessment.status === 'ready') && (
            <Button variant="secondary" size="sm" onClick={() => dismissMut.mutate()} disabled={dismissMut.isPending}>
              Dismiss
            </Button>
          )}
        </div>

        {/* Pending questions */}
        {assessment.pendingQuestions > 0 && (
          <div className="rounded-lg border border-accent-cyan/30 bg-accent-cyan/5 p-3 mb-3">
            <p className="text-xs font-medium text-accent-cyan mb-2">
              Dex has {assessment.pendingQuestions} question{assessment.pendingQuestions !== 1 ? 's' : ''} for you
            </p>
            {assessment.questions.filter(q => q.status === 'pending').map(q => (
              <div key={q.id} className="text-xs text-text-secondary mb-1">• {q.question}</div>
            ))}
            <Button variant="primary" size="sm" onClick={() => navigate(`/ideas?open=${ideaId || assessment.project_id}`)} className="mt-2">
              <MessageSquare className="w-3.5 h-3.5 mr-1.5" /> Answer in Ideas Lab
            </Button>
          </div>
        )}

        {/* Affected tasks */}
        {affectedItems.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold">
              {affectedItems.length} task{affectedItems.length !== 1 ? 's' : ''} affected
            </p>
            {affectedItems.map(item => {
              const impactCfg = IMPACT_COLOURS[item.impact_level]
              return (
                <div key={item.id} className="rounded-lg border border-border bg-bg-secondary p-2.5 flex items-start gap-2.5">
                  <div className={cn('w-2 h-2 rounded-full mt-1 shrink-0', impactCfg.dot)} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-text-primary truncate">{item.task_title}</span>
                      <span className={cn('text-[10px] font-medium capitalize', impactCfg.text)}>{item.impact_level}</span>
                      <span className="text-[10px] text-text-tertiary">→ {item.recommendation}</span>
                    </div>
                    {item.reasoning && <p className="text-[10px] text-text-tertiary mt-0.5">{item.reasoning}</p>}
                    {item.task_status !== 'done' && <span className="text-[10px] text-text-tertiary/50">{item.task_status} · {item.task_stage}</span>}
                    {item.task_status === 'done' && <span className="text-[10px] text-accent-green">Completed</span>}

                    {/* CEO decision buttons */}
                    {isActionable && !item.ceo_decision && (
                      <div className="flex gap-1 mt-1.5">
                        <button onClick={() => decideMut.mutate({ itemId: item.id, decision: 'approved' })}
                          className="px-2 py-0.5 rounded text-[10px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20 transition-colors">
                          Accept
                        </button>
                        <button onClick={() => decideMut.mutate({ itemId: item.id, decision: 'dismissed' })}
                          className="px-2 py-0.5 rounded text-[10px] font-medium bg-bg-tertiary text-text-tertiary hover:text-text-secondary transition-colors">
                          Dismiss
                        </button>
                      </div>
                    )}
                    {item.ceo_decision && (
                      <span className="text-[10px] text-accent-green mt-1 inline-block">✓ {item.ceo_decision}</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {assessment.status === 'pending' && affectedItems.length === 0 && (
          <p className="text-xs text-text-tertiary">Analysis pending — Dex will assess impact on {assessment.items.length} task{assessment.items.length !== 1 ? 's' : ''}</p>
        )}
      </CardContent>
    </Card>
  )
}

// ─── Pipeline Tab ─────────────────────────────────────────────────────

function PipelineTab({ projectId, currentStage, stages }: { projectId: string; currentStage: string; stages: StageDefinition[] }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const gateQuery = useQuery({
    queryKey: ['gate-validation', projectId],
    queryFn: () => validateGate(projectId),
    refetchInterval: 30000,
  })

  const requestMut = useMutation({
    mutationFn: () => requestGateAdvance(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-gates'] })
    },
  })

  const sendBackMut = useMutation({
    mutationFn: (reason: string) => sendBackStage(projectId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
    },
  })

  const handleSendBack = () => {
    const reason = prompt('Why send this back? (required)')
    if (!reason || reason.trim().length < 5) {
      if (reason !== null) alert('Reason must be at least 5 characters')
      return
    }
    sendBackMut.mutate(reason)
  }

  const gate = gateQuery.data
  const currentIdx = stages.findIndex(s => s.key === currentStage)
  const isLastStage = currentIdx >= stages.length - 1

  return (
    <div className="space-y-4">
      {/* Current position */}
      <Card className="p-4">
        <div className="flex items-center gap-3 mb-3">
          <span className="text-2xl">{stages[currentIdx]?.emoji}</span>
          <div>
            <p className="text-sm font-semibold text-text-primary">Currently: {stages[currentIdx]?.label}</p>
            {gate?.nextStage && (
              <p className="text-xs text-text-tertiary">Next: {stages.find(s => s.key === gate.nextStage)?.emoji} {stages.find(s => s.key === gate.nextStage)?.label}</p>
            )}
          </div>
        </div>

        {!isLastStage && gate && (
          <div className="space-y-3 pt-3 border-t border-border/50">
            {/* Gate info */}
            {gate.gateName && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-text-tertiary">Gate:</span>
                <span className="text-text-secondary font-medium">{gate.gateName}</span>
                {gate.gateNumber && <Badge variant="purple" className="text-[10px]">Gate {gate.gateNumber}</Badge>}
              </div>
            )}

            {/* Requirement */}
            {gate.requirementText && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-text-tertiary">Requirement:</span>
                <span className={gate.ok ? 'text-accent-green' : 'text-accent-yellow'}>{gate.requirementText}</span>
                {gate.ok && <CheckCircle2 className="w-3 h-3 text-accent-green" />}
              </div>
            )}

            {/* Task progress */}
            {(gate.taskCount ?? 0) > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-text-tertiary">Tasks:</span>
                <span className="text-text-secondary">{gate.doneCount} / {gate.taskCount} completed</span>
              </div>
            )}

            {/* Action button */}
            <Button
              variant="primary"
              size="sm"
              onClick={() => requestMut.mutate()}
              disabled={requestMut.isPending || (!gate.ok && gate.reason === 'Advancement already pending')}
            >
              {requestMut.isPending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
              ) : (
                <ArrowLeft className="w-3.5 h-3.5 mr-1.5 rotate-180" />
              )}
              {gate.reason === 'Advancement already pending' ? 'Advance Pending — Check Dashboard' : gate.ok ? 'Request Stage Advance' : 'Request Advance (Override)'}
            </Button>
            {requestMut.isSuccess && (
              <p className="text-xs text-accent-green">Advance requested — check the Dashboard to approve</p>
            )}
            {requestMut.error && (
              <p className="text-xs text-accent-red">{(requestMut.error as Error).message}</p>
            )}
            {sendBackMut.error && (
              <p className="text-xs text-accent-red">{(sendBackMut.error as Error).message}</p>
            )}

            {/* Send back button — only show if not at first stage */}
            {currentIdx > 0 && (
              <Button variant="secondary" size="sm" onClick={handleSendBack} disabled={sendBackMut.isPending} className="mt-1">
                <Undo2 className="w-3.5 h-3.5 mr-1.5" />
                Send Back to {stages[currentIdx - 1]?.label}
              </Button>
            )}
          </div>
        )}

        {isLastStage && (
          <p className="text-xs text-accent-green pt-2 border-t border-border/50">🎉 This project is at the final stage</p>
        )}
      </Card>
    </div>
  )
}

// ─── Placeholder Tabs ──────────────────────────────────────────────────

function PlaceholderTab({ icon: Icon, title, description }: { icon: any; title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16">
      <div className="w-14 h-14 rounded-2xl bg-bg-tertiary flex items-center justify-center mb-4">
        <Icon className="w-7 h-7 text-text-tertiary" />
      </div>
      <p className="text-sm font-medium text-text-secondary">{title}</p>
      <p className="text-xs text-text-tertiary mt-1 text-center max-w-xs">{description}</p>
    </div>
  )
}

// ─── Main Component ──────────────────────────────────────────────────────

type TabKey = 'brief' | 'pipeline' | 'tasks' | 'costs'

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [tab, setTab] = useState<TabKey>('brief')

  const { data, isLoading, error } = useQuery({
    queryKey: ['project-detail', id],
    queryFn: () => getProjectDetail(id!),
    enabled: !!id,
  })

  const stalenessQuery = useQuery({
    queryKey: ['brief-staleness', id],
    queryFn: () => checkBriefStaleness(id!),
    enabled: !!id,
    refetchInterval: 30000,
  })

  const assessmentQuery = useQuery({
    queryKey: ['active-assessment', id],
    queryFn: () => getActiveAssessment(id!),
    enabled: !!id,
    refetchInterval: 15000,
  })

  const staleness = stalenessQuery.data
  const activeAssessment = assessmentQuery.data

  const project = data?.project
  const stages = data?.stages ?? []
  const statusConfig = STATUS_CONFIG[project?.status ?? 'active'] ?? STATUS_CONFIG.active

  if (isLoading) {
    return (
      <PageContainer>
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-bg-tertiary rounded-lg w-1/3" />
          <div className="h-20 bg-bg-tertiary rounded-xl" />
          <div className="h-64 bg-bg-tertiary rounded-xl" />
        </div>
      </PageContainer>
    )
  }

  if (error || !project) {
    return (
      <PageContainer>
        <div className="flex flex-col items-center justify-center py-20">
          <p className="text-sm text-accent-red mb-4">{error ? (error as Error).message : 'Project not found'}</p>
          <Button variant="secondary" size="sm" onClick={() => navigate('/projects')}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Projects
          </Button>
        </div>
      </PageContainer>
    )
  }

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'brief', label: 'Brief', icon: FileText },
    { key: 'pipeline', label: 'Pipeline', icon: Activity },
    { key: 'tasks', label: 'Tasks', icon: ListTodo },
    { key: 'costs', label: 'Costs', icon: DollarSign },
  ]

  const currentStageInfo = stages.find(s => s.key === project.stage)

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
        <button
          onClick={() => navigate('/projects')}
          className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-semibold text-text-primary truncate">{project.name}</h1>
            <Badge variant={statusConfig.variant} className="text-[10px]">{statusConfig.label}</Badge>
          </div>
          <p className="text-xs text-text-tertiary mt-0.5">
            {currentStageInfo?.emoji} {currentStageInfo?.label ?? project.stage} · Created {new Date(project.created_at).toLocaleDateString()}
          </p>
        </div>
        {project.ideaId && (
          <Button variant="secondary" size="sm" onClick={() => navigate(`/ideas?open=${project.ideaId}`)}
            className={cn('shrink-0', activeAssessment?.pendingQuestions ? 'ring-2 ring-accent-yellow/50 animate-pulse' : '')}>
            <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
            {activeAssessment?.pendingQuestions ? `Discuss (${activeAssessment.pendingQuestions} Q)` : 'Discuss'}
          </Button>
        )}
      </div>

      {/* Stage pipeline */}
      <div className="mb-5">
        <StagePipelineDetail currentStage={project.stage} stages={stages} />
      </div>

      {/* Brief staleness banner */}
      {staleness?.stale && !activeAssessment && (
        <div className="mb-4 rounded-lg border border-accent-yellow/30 bg-accent-yellow/5 p-3 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-accent-yellow shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-accent-yellow">Canvas updated since brief was generated</p>
            <p className="text-[10px] text-text-tertiary mt-0.5">
              {staleness.newerItemsCount} canvas item{staleness.newerItemsCount !== 1 ? 's' : ''} added/changed.
              Regenerate the brief from Ideas Lab to trigger an impact assessment.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate(`/ideas?open=${project.ideaId}`)}>
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> Review
          </Button>
        </div>
      )}

      {/* Active impact assessment banner */}
      {activeAssessment && (
        <ImpactBanner assessment={activeAssessment} projectId={project.id} ideaId={project.ideaId} />
      )}

      {/* Tabs */}
      <div className="flex mb-5 bg-bg-tertiary rounded-lg p-1 overflow-x-auto scrollbar-none">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium transition-all whitespace-nowrap min-w-0',
              tab === t.key
                ? 'bg-bg-secondary text-accent-cyan shadow-sm'
                : 'text-text-tertiary hover:text-text-primary'
            )}
          >
            <t.icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>

      {/* Tab content */}
      {tab === 'brief' && <BriefTab brief={project.brief} />}
      {tab === 'pipeline' && (
        <PipelineTab projectId={project.id} currentStage={project.stage} stages={stages} />
      )}
      {tab === 'tasks' && (
        <ProjectTasksTab projectId={project.id} projectStage={project.stage} tasks={project.tasks ?? []} />
      )}
      {tab === 'costs' && (
        <PlaceholderTab icon={DollarSign} title="Costs" description="Budget vs. actual spend breakdown — coming in Phase 6" />
      )}
    </PageContainer>
  )
}
