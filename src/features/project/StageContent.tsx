/**
 * StageContent — renders stage task list, gate panel, add-task form, and action buttons.
 * This is the main content area for each project stage.
 * @module components/project/StageContent
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ListTodo, Lock, Play, Loader2, Square, ChevronDown,
  Plus, Trash2, RotateCcw, CheckCircle2, Undo2, Lightbulb,
  MessageSquare, Hand, CheckCircle, XCircle, Clock, Calendar, ClipboardCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { InputDialog } from '@/components/ui/InputDialog'
import { NoticeDialog } from '@/components/ui/NoticeDialog'
import { cn } from '@/lib/utils'
import { useViewportClass } from '@/hooks/useMediaQuery'
import { TASK_STATUS_CONFIG, TASK_TRANSITIONS } from '@/constants/projectStages'
import { transitionTask, deleteTask, createTask, validateGate, directAdvance, sendBackStage, runTask, abortTask } from '@/services/TaskService'
import { reviewDeliverable, approveEngineeringTask, rejectEngineeringTaskRevert, rejectEngineeringTaskNotes } from '@/services/OrchestratorService'
import { claimTask, unclaimTask, completeManualTask, returnToIdeas } from '@/services/ProjectService'
import type { StageDefinition } from '@/services/ProjectService'
import { listJobs, stopJob, pauseJob, deleteJob, type WorkQueueJob } from '@/services/WorkQueueService'
import { ScheduleDialog } from '@/components/ui/ScheduleDialog'
import { SessionViewerDialog } from './SessionViewerDialog'
import { CliSessionDialog } from './CliSessionDialog'
import { TaskExpandedDetails } from './TaskExpandedDetails'
import { DeliverablePanel } from './DeliverablePanel'
import { BriefStageViewer } from './BriefStageViewer'
import { ElapsedTimer, LastActivityLabel } from './LastActivityLabel'
import { TaskMetaChip } from './TaskMetaChip'

/** Props for the StageContent component. */
interface StageContentProps {
  projectId: string
  stageKey: string
  stageLabel: string
  stageEmoji: string
  currentStage: string
  stages: StageDefinition[]
  tasks: any[]
  briefExists: boolean
  brief?: any
  pipelineRunning?: boolean
  taskSessionKeys?: Record<string, string>
  pipelineCurrentTaskId?: string | null
  resetTaskConfirm?: { id: string; title: string; department_id: string | null } | null
  setResetTaskConfirm?: (v: { id: string; title: string; department_id: string | null } | null) => void
  resetTaskMut?: any
  onManualRunStart?: () => Promise<void> | void
  lastActivity?: Record<string, { message: string; time: number }>
  onClearResumeStage?: () => void
}

/**
 * Renders the content for a single project stage — task list with actions,
 * gate validation panel, add-task form, and session viewer dialogs.
 */
export function StageContent({ projectId, stageKey, currentStage, stages, tasks, brief, pipelineRunning, taskSessionKeys, pipelineCurrentTaskId, setResetTaskConfirm, resetTaskMut, onManualRunStart, lastActivity, onClearResumeStage }: StageContentProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const viewportClass = useViewportClass()
  const isNarrowMobile = viewportClass === 'narrow-mobile'
  const currentIdx = stages.findIndex(s => s.key === currentStage)
  const stageIdx = stages.findIndex(s => s.key === stageKey)
  const isCurrent = stageKey === currentStage
  const isPast = stageIdx < currentIdx
  const isFuture = stageIdx > currentIdx
  const prevStage = stageIdx > 0 ? stages[stageIdx - 1] : null

  // Tasks for this stage
  const stageTasks = tasks.filter(t => t.stage === stageKey).sort((a: any, b: any) => (a.sort_order ?? 999) - (b.sort_order ?? 999))
  const doneTasks = stageTasks.filter(t => t.status === 'done')

  // State
  const [running, setRunning] = useState<string | null>(null)
  const [expandedTask, setExpandedTask] = useState<string | null>(null)
  const [addingTask, setAddingTask] = useState(false)
  const [newTask, setNewTask] = useState({ title: '', description: '', priority: 'medium', department_id: '' })
  const [deleteConfirm, setDeleteConfirm] = useState<{ id: string; title: string } | null>(null)
  const [rejectDialog, setRejectDialog] = useState<string | null>(null)
  const [sendBackDialog, setSendBackDialog] = useState(false)
  const [sendBackReason, setSendBackReason] = useState('')
  const [returnToIdeasConfirm, setReturnToIdeasConfirm] = useState(false)
  const [errorNotice, setErrorNotice] = useState<string | null>(null)
  const [sessionViewer, setSessionViewer] = useState<{ sessionKey: string; taskTitle: string; taskId?: string; isCliTask?: boolean; isRunning?: boolean; attempt?: number; departmentId?: string } | null>(null)

  // Schedule dialog state
  const [scheduleDialog, setScheduleDialog] = useState<{
    type: 'task'; taskId: string; title: string
  } | null>(null)
  const [bulkScheduleOpen, setBulkScheduleOpen] = useState(false)
  const [showScheduled, setShowScheduled] = useState(false)

  // Fetch scheduled jobs for this project
  const scheduledJobsQ = useQuery({
    queryKey: ['project-scheduled-jobs', projectId],
    queryFn: () => listJobs({ projectId, status: 'queued,scheduled,running,paused' }),
    refetchInterval: 30_000,
  })
  const scheduledJobs = scheduledJobsQ.data?.jobs ?? []
  const getScheduledJob = (taskId: string): WorkQueueJob | undefined =>
    scheduledJobs.find(j => j.task_id === taskId)

  // Gate query (only for current stage)
  const gateQuery = useQuery({
    queryKey: ['gate-validation', projectId],
    queryFn: () => validateGate(projectId),
    enabled: isCurrent,
    refetchInterval: 30000,
  })

  const advanceMut = useMutation({
    mutationFn: () => directAdvance(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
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
      onClearResumeStage?.()
    },
  })

  const returnToIdeasMut = useMutation({
    mutationFn: () => returnToIdeas(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      navigate('/projects')
    },
  })

  const transitionMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => transitionTask(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
    },
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteTask(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
    },
  })

  const handleDeleteTask = (taskId: string, title: string) => {
    setDeleteConfirm({ id: taskId, title })
  }

  const createMut = useMutation({
    mutationFn: (task: { title: string; description: string; priority: string; department_id?: string }) =>
      createTask({ ...task, project_id: projectId, stage: stageKey, status: 'queued', department_id: task.department_id || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      setAddingTask(false)
      setNewTask({ title: '', description: '', priority: 'medium', department_id: '' })
    },
  })

  const reviewMut = useMutation({
    mutationFn: ({ id, decision, notes }: { id: string; decision: string; notes?: string }) =>
      reviewDeliverable(id, decision, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      queryClient.invalidateQueries({ queryKey: ['project-costs', projectId] })
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      setExpandedTask(null)
    },
  })

  // Engineering-specific mutations
  const [engRejectRevertDialog, setEngRejectRevertDialog] = useState<string | null>(null)
  const [engRejectNotesDialog, setEngRejectNotesDialog] = useState<string | null>(null)

  const engApproveMut = useMutation({
    mutationFn: (taskId: string) => approveEngineeringTask(taskId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      setExpandedTask(null)
    },
  })

  const engRejectRevertMut = useMutation({
    mutationFn: ({ taskId, notes }: { taskId: string; notes?: string }) => rejectEngineeringTaskRevert(taskId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      setExpandedTask(null)
    },
  })

  const engRejectNotesMut = useMutation({
    mutationFn: ({ taskId, notes }: { taskId: string; notes?: string }) => rejectEngineeringTaskNotes(taskId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      setExpandedTask(null)
    },
  })

  const handleSendBack = () => {
    setSendBackDialog(true)
  }

  const handleRunTask = async (taskId: string) => {
    setRunning(taskId)
    await onManualRunStart?.()
    try {
      await runTask(taskId)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    } catch (err) {
      setErrorNotice((err as Error).message)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    } finally {
      setRunning(null)
    }
  }

  const [stopping, setStopping] = useState<string | null>(null)
  const [stopConfirm, setStopConfirm] = useState<{ id: string; title: string } | null>(null)
  const handleStopTask = async (taskId: string) => {
    setStopping(taskId)
    try {
      await abortTask(taskId)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      setErrorNotice('Task stopped')
    } catch (err) {
      setErrorNotice((err as Error).message)
    } finally {
      setStopping(null)
    }
  }

  const gate = gateQuery.data

  // ── Idea stage ──
  if (stageKey === 'idea') {
    return (
      <div className="py-8 text-center">
        <span className="text-3xl mb-2 block">💡</span>
        <p className="text-xs text-text-tertiary">The original idea. View it in Ideas Lab.</p>
      </div>
    )
  }

  // ── Brief stage — tabbed version viewer ──
  if (stageKey === 'brief') {
    return <BriefStageViewer projectId={projectId} brief={brief} />
  }

  // ── Task stages (spec, design, build, test, launch, etc.) ──

  // Future stage — locked
  if (isFuture) {
    return (
      <div className="space-y-2">
        {stageTasks.length === 0 ? (
          <div className="py-6 text-center">
            <Lock className="w-6 h-6 text-text-tertiary/30 mx-auto mb-2" />
            <p className="text-xs text-text-tertiary">Tasks will appear when this stage is reached</p>
            {prevStage && <p className="text-[10px] text-text-tertiary/60 mt-1">Unlocks after {prevStage.emoji} {prevStage.label} approval</p>}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-2">
              <Lock className="w-3 h-3 text-text-tertiary/50" />
              <p className="text-[10px] text-text-tertiary">
                {stageTasks.length} task{stageTasks.length !== 1 ? 's' : ''} planned · Unlocks after {prevStage?.emoji} {prevStage?.label} approval
              </p>
            </div>
            {stageTasks.map(task => (
              <div key={task.id} className="rounded-lg border border-border/30 bg-bg-secondary/60 p-2.5">
                <p className="text-xs text-text-secondary">{task.title}</p>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  {task.department_name && <span className="text-[10px] text-text-tertiary">{task.department_name}</span>}
                  <span className={cn('text-[9px] font-medium px-1.5 py-0.5 rounded',
                    task.priority === 'critical' ? 'text-accent-red bg-accent-red/10' :
                    task.priority === 'high' ? 'text-accent-yellow bg-accent-yellow/10' :
                    task.priority === 'medium' ? 'text-accent-cyan bg-accent-cyan/10' :
                    'text-text-tertiary bg-bg-tertiary'
                  )}>{task.priority}</span>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    )
  }

  // ── Current or past stage — show tasks with actions ──
  return (
    <div className="space-y-3">
      {isCurrent && stageTasks.length === 0 && (
        <div className="py-6 text-center">
          <ListTodo className="w-8 h-8 text-text-tertiary mx-auto mb-2" />
          <p className="text-xs text-text-tertiary">No tasks yet for this stage</p>
          <p className="text-[10px] text-text-tertiary/60 mt-1">Tasks are created from the Spec deliverable when approved</p>
        </div>
      )}

      {stageTasks.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {['in_progress', 'validating', 'pending_review', 'review', 'queued', 'done', 'blocked'].map(status => {
              const count = stageTasks.filter(t => t.status === status).length
              if (count === 0) return null
              const cfg = TASK_STATUS_CONFIG[status]
              return (
                <div key={status} className="flex items-center gap-1">
                  <div className={cn('w-1.5 h-1.5 rounded-full', cfg.dot)} />
                  <span className={cn('text-[10px] font-medium', cfg.colour)}>{count} {cfg.label}</span>
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1 shrink-0">
            {isCurrent && stageTasks.filter(t => t.status === 'queued').length > 1 && (
              <button onClick={() => setBulkScheduleOpen(true)}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-text-tertiary hover:text-accent-cyan hover:bg-accent-cyan/10 transition-colors">
                <Calendar className="w-3 h-3" /> Schedule all ▾
              </button>
            )}
            <button onClick={() => setAddingTask(!addingTask)}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-text-tertiary hover:text-accent-cyan hover:bg-accent-cyan/10 transition-colors">
              <Plus className="w-3 h-3" /> Add
            </button>
          </div>
        </div>
      )}

      {addingTask && (
        <div className={cn('rounded-lg border border-accent-cyan/30 bg-bg-secondary space-y-2', isNarrowMobile ? 'p-2.5' : 'p-3')}>
          <input type="text" placeholder="Task title" value={newTask.title}
            onChange={e => setNewTask({ ...newTask, title: e.target.value })}
            className="w-full min-h-[44px] bg-bg-tertiary border border-border rounded px-3 py-1.5 text-sm text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50" autoFocus />
          <textarea placeholder="Description (optional)" value={newTask.description}
            onChange={e => setNewTask({ ...newTask, description: e.target.value })} rows={2}
            className="w-full min-h-[88px] bg-bg-tertiary border border-border rounded px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50 resize-none" />
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <select value={newTask.priority} onChange={e => setNewTask({ ...newTask, priority: e.target.value })}
              className="min-h-[44px] bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:outline-none">
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select value={newTask.department_id} onChange={e => setNewTask({ ...newTask, department_id: e.target.value })}
              className="min-h-[44px] bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:outline-none">
              <option value="">No department</option>
              <option value="product">Product</option>
              <option value="design">Design</option>
              <option value="engineering">Engineering</option>
              <option value="qa">QA</option>
              <option value="ops">Ops</option>
              <option value="marketing">Marketing</option>
            </select>
            <div className="flex-1 hidden md:block" />
            <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
            <button onClick={() => { setAddingTask(false); setNewTask({ title: '', description: '', priority: 'medium', department_id: '' }) }}
              className="px-2 py-1 min-h-[44px] rounded text-xs text-text-tertiary hover:text-text-primary transition-colors">Cancel</button>
            <button onClick={() => newTask.title.trim() && createMut.mutate(newTask)}
              disabled={!newTask.title.trim() || createMut.isPending}
              className="px-3 py-1 min-h-[44px] rounded-md text-xs font-medium bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30 ring-1 ring-accent-cyan/30 disabled:opacity-50 transition-all">
              {createMut.isPending ? 'Adding…' : 'Add'}
            </button>
            </div>
          </div>
        </div>
      )}

      {/* Task list */}
      {stageTasks.map(task => {
        const cfg = TASK_STATUS_CONFIG[task.status] ?? TASK_STATUS_CONFIG.queued
        const transitions = (isCurrent || isPast) ? (TASK_TRANSITIONS[task.status] ?? []) : []
        const isExpanded = expandedTask === task.id
        const hasDeliverable = task.status === 'review' || task.status === 'done' || task.status === 'pending_review'
        const isNextInSequence = stageKey === 'build' ? task.sort_order === Math.min(...stageTasks.filter(t => t.status === 'queued').map(t => t.sort_order ?? 999)) : true
        const hasActiveTask = stageTasks.some(t => t.status === 'in_progress' || t.status === 'validating' || t.status === 'manual_in_progress')
        const canRun = isCurrent && task.status === 'queued' && task.department_id && isNextInSequence && !hasActiveTask
        const sortedStageTasks = [...stageTasks].sort((a: any, b: any) => (a.sort_order ?? 999) - (b.sort_order ?? 999))
        const taskSortIdx = sortedStageTasks.findIndex((t: any) => t.id === task.id)
        const precedingIncomplete = taskSortIdx > 0 && sortedStageTasks.slice(0, taskSortIdx).some((t: any) => t.status !== 'done' && t.status !== 'skipped')

        return (
          <div key={task.id} className={cn(
              'rounded-lg border-2 bg-bg-secondary overflow-hidden transition-all duration-300',
              (running === task.id || task.status === 'in_progress' || task.status === 'validating' || pipelineCurrentTaskId === task.id)
                ? 'border-accent-cyan shadow-[0_0_20px_rgba(34,211,238,0.25),0_0_40px_rgba(34,211,238,0.1)] bg-accent-cyan/[0.03]'
                : (task.status === 'review' || task.status === 'pending_review')
                ? 'border-accent-yellow shadow-[0_0_16px_rgba(234,179,8,0.2),0_0_32px_rgba(234,179,8,0.08)] bg-accent-yellow/[0.03]'
                : task.status === 'done'
                ? 'border-accent-green/50'
                : task.status === 'manual_in_progress'
                ? 'border-accent-purple/60 shadow-[0_0_16px_rgba(168,85,247,0.2),0_0_32px_rgba(168,85,247,0.08)] bg-accent-purple/[0.03]'
                : task.status === 'blocked'
                ? 'border-accent-red/60 shadow-[0_0_12px_rgba(239,68,68,0.15)]'
                : 'border-border'
            )}>
            <div
className="p-3 flex flex-col gap-3 sm:flex-row sm:items-center cursor-pointer hover:bg-bg-tertiary/30 transition-colors"
              onClick={() => setExpandedTask(isExpanded ? null : task.id)}
            >
              <div className={cn('w-2 h-2 rounded-full shrink-0', cfg.dot)} />
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-xs font-medium text-text-primary truncate">{task.title}</p>
                  {task.status === 'review' && <span className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-accent-yellow/10 text-accent-yellow shrink-0">Review</span>}
                  {task.status === 'manual_in_progress' && <span className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-accent-purple/10 text-accent-purple shrink-0">👤 Manual</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  {task.department_name && <span className="text-[10px] text-text-tertiary">{task.department_name}</span>}
                  <span className={cn('text-[9px] font-medium px-1.5 py-0.5 rounded',
                    task.priority === 'critical' ? 'text-accent-red bg-accent-red/10' :
                    task.priority === 'high' ? 'text-accent-yellow bg-accent-yellow/10' :
                    task.priority === 'medium' ? 'text-accent-cyan bg-accent-cyan/10' :
                    'text-text-tertiary bg-bg-tertiary'
                  )}>{task.priority}</span>
                  {task.description && <span className="text-[10px] text-text-tertiary/60 truncate max-w-[180px]">{task.description}</span>}
                  {(() => {
                    const sj = getScheduledJob(task.id)
                    if (!sj) return null
                    return (
                      <span className="flex items-center gap-0.5 text-[9px] text-accent-cyan pl-1 border-l-2 border-accent-cyan/30">
                        <Clock className="w-2.5 h-2.5" />
                        {new Date(sj.scheduled_at ?? sj.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </span>
                    )
                  })()}
                  {task.engine_override && (
                    <span className="text-[9px] font-medium px-1 py-0.5 rounded bg-accent-yellow/10 text-accent-yellow">
                      ⚡ {task.engine_override === 'claude-code' ? 'CC' : task.engine_override === 'cursor' ? 'Cur' : task.engine_override}
                    </span>
                  )}
                  {(task.status === 'in_progress' || task.status === 'validating') && (
                    <ElapsedTimer startedAt={task.started_at} />
                  )}
                  {(task.status === 'in_progress' || task.status === 'validating') && lastActivity?.[task.id] && (
                    <LastActivityLabel activity={lastActivity[task.id]} />
                  )}
                </div>
                <div className="mt-1">
                  <TaskMetaChip
                    taskId={task.id}
                    isActive={task.status === 'in_progress' || task.status === 'validating' || running === task.id}
                  />
                </div>
              </div>
              <div className={cn('flex flex-wrap shrink-0 w-full sm:w-auto', isNarrowMobile ? 'gap-0.5' : 'gap-1')} onClick={e => e.stopPropagation()}>
                {canRun && task.status !== 'in_progress' && !precedingIncomplete && (
                  <button type="button" onClick={() => handleRunTask(task.id)} disabled={running === task.id || !!pipelineRunning}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30 ring-1 ring-accent-cyan/30 transition-all disabled:opacity-50">
                    {running === task.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                    {running === task.id ? 'Running…' : 'Run'}
                  </button>
                )}
                {canRun && task.status !== 'in_progress' && precedingIncomplete && (
                  <span className="text-[10px] text-text-quaternary italic px-2" title="Previous task must be approved first">
                    ⏳ Waiting for previous task
                  </span>
                )}
                {canRun && task.status !== 'in_progress' && !precedingIncomplete && (
                  <button type="button" onClick={async () => {
                    try { await claimTask(task.id); queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] }) }
                    catch (e: unknown) { alert('Cannot claim task: ' + (e instanceof Error ? e.message : String(e))) }
                  }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 ring-1 ring-accent-purple/20 transition-all">
                    <Hand className="w-3 h-3" /> I'll Do This
                  </button>
                )}
                {task.status === 'manual_in_progress' && (
                  <>
                    <button type="button" onClick={async () => {
                      try {
                        const result = await completeManualTask(task.id)
                        if (!result.ok) { alert('Completion failed: ' + (result.error || 'Validation failed')) }
                        queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
                      } catch (e: unknown) { alert(e instanceof Error ? e.message : String(e)) }
                    }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-green/20 text-accent-green hover:bg-accent-green/30 ring-1 ring-accent-green/20 transition-all">
                      <CheckCircle className="w-3 h-3" /> Mark Complete
                    </button>
                    <button type="button" onClick={async () => {
                      try { await unclaimTask(task.id); queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] }) }
                      catch (e: unknown) { alert(e instanceof Error ? e.message : String(e)) }
                    }}
                      className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-text-tertiary hover:text-accent-red hover:bg-accent-red/10 transition-all">
                      <XCircle className="w-3 h-3" /> Cancel
                    </button>
                  </>
                )}
                {(task.status === 'in_progress' || task.status === 'validating' || running === task.id) && (
                  <button type="button"
                    onClick={() => setStopConfirm({ id: task.id, title: task.title })}
                    disabled={stopping === task.id}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-red/20 text-accent-red hover:bg-accent-red/30 ring-1 ring-accent-red/30 transition-all disabled:opacity-50">
                    {stopping === task.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Square className="w-3 h-3" />}
                    {stopping === task.id ? 'Stopping…' : 'Stop'}
                  </button>
                )}
                {(running === task.id || task.status !== 'queued' || pipelineCurrentTaskId === task.id || task.status === 'blocked') && (
                  <button
                    type="button"
                    onClick={() => {
                      const liveKey = taskSessionKeys?.[task.id]
                      const dbKey = task.last_session_key
                      const sessionKey = liveKey || dbKey
                      if (!sessionKey) {
                        setErrorNotice('Session data not available yet — try again shortly')
                        return
                      }
                      // Close any existing dialog before opening a new one (prevent stacking)
                      if (sessionViewer) setSessionViewer(null)
                      const isCliTask = sessionKey.startsWith('cli:')
                      const taskRunning = task.status === 'in_progress' || task.status === 'validating'
                      setSessionViewer({
                        sessionKey,
                        taskTitle: task.title,
                        taskId: task.id,
                        isCliTask,
                        isRunning: taskRunning,
                        attempt: task.last_attempt || 1,
                        departmentId: task.department_id,
                      })
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-accent-magenta/10 text-accent-magenta hover:bg-accent-magenta/20 ring-1 ring-accent-magenta/20 transition-all"
                  >
                    <MessageSquare className="w-3 h-3" />
                    Session
                  </button>
                )}
                {task.status !== 'queued' && task.status !== 'in_progress' && task.status !== 'validating' && (
                  <button type="button"
                    onClick={() => navigate(`/projects/${projectId}/chat?mode=review_task&taskId=${task.id}`)}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-accent-amber/10 text-accent-amber hover:bg-accent-amber/20 ring-1 ring-accent-amber/20 transition-all">
                    <ClipboardCheck className="w-3 h-3" />
                    Review
                  </button>
                )}
                {transitions.length > 0 && transitions.map(t => (
                  <button key={t.to} type="button" onClick={() => transitionMut.mutate({ id: task.id, status: t.to })}
                    disabled={transitionMut.isPending}
                    className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors disabled:opacity-50">
                    <t.icon className="w-3 h-3" />{t.label}
                  </button>
                ))}

                {task.status === 'queued' && isCurrent && (
                  <button type="button"
                    onClick={() => setScheduleDialog({ type: 'task', taskId: task.id, title: task.title })}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-text-tertiary hover:text-accent-cyan hover:bg-accent-cyan/10 transition-colors">
                    <Calendar className="w-3 h-3" /> Schedule
                  </button>
                )}
                {task.status !== 'in_progress' && (
                  <button type="button" onClick={() => handleDeleteTask(task.id, task.title)}
                    disabled={deleteMut.isPending}
                    className="p-1 rounded text-text-tertiary/40 hover:text-accent-red hover:bg-accent-red/10 transition-colors disabled:opacity-50">
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
                {task.status !== 'queued' && task.status !== 'in_progress' && task.status !== 'validating' && setResetTaskConfirm && (
                  <button type="button" onClick={() => setResetTaskConfirm({ id: task.id, title: task.title, department_id: task.department_id })}
                    disabled={resetTaskMut?.isPending}
                    className="p-1 rounded text-text-tertiary/40 hover:text-accent-magenta hover:bg-accent-magenta/10 transition-colors disabled:opacity-50"
                    title="Reset task to queued">
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
              <ChevronDown className={cn(isNarrowMobile ? 'w-3.5 h-3.5' : 'w-3 h-3', 'text-text-tertiary transition-transform shrink-0', isExpanded && 'rotate-180')} />
            </div>
            {isExpanded && (
              <div className={cn(isNarrowMobile ? 'px-2.5 pb-2.5 space-y-2.5' : 'px-3 pb-3 space-y-3')}>
                <TaskExpandedDetails task={task} projectId={projectId} isCurrent={isCurrent} />
                {hasDeliverable && (
                  <DeliverablePanel taskId={task.id} taskStatus={task.status}
                    isEngineering={task.department_id === 'engineering' && task.stage === 'build'}
                    onReview={(delId, decision, notes) => reviewMut.mutate({ id: delId, decision, notes })}
                    onReject={(delId) => setRejectDialog(delId)}
                    onEngineeringApprove={(tid) => engApproveMut.mutate(tid)}
                    onEngineeringRejectRevert={(tid) => setEngRejectRevertDialog(tid)}
                    onEngineeringRejectNotes={(tid) => setEngRejectNotesDialog(tid)}
                    reviewing={reviewMut.isPending || engApproveMut.isPending || engRejectRevertMut.isPending || engRejectNotesMut.isPending} />
                )}
              </div>
            )}
          </div>
        )
      })}

      {/* Scheduled Work panel */}
      {scheduledJobs.length > 0 && (
        <div className="mt-4 border border-border-subtle rounded-lg overflow-hidden">
          <button onClick={() => setShowScheduled(!showScheduled)}
            className="flex items-center justify-between w-full px-4 py-3 bg-bg-tertiary text-sm">
            <span className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-accent-cyan" />
              Scheduled Work ({scheduledJobs.length})
            </span>
            <ChevronDown className={cn("w-4 h-4 transition-transform", showScheduled && "rotate-180")} />
          </button>
          {showScheduled && (
            <div className="divide-y divide-border-subtle">
              {scheduledJobs.map(job => (
                <div key={job.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-4 py-3 text-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <span className="text-text-tertiary text-xs">
                      {new Date(job.scheduled_at || job.next_run_at || job.created_at).toLocaleString([], { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' })}
                    </span>
                    <span className="text-text-primary">{job.title}</span>
                    {job.model_override && <Badge variant="info" className="text-[9px]">{job.model_override.split('/').pop()}</Badge>}
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                    {job.status === 'running'
                      ? <Button size="sm" variant="danger" onClick={() => { stopJob(job.id).then(() => queryClient.invalidateQueries({ queryKey: ['project-scheduled-jobs', projectId] })) }}>Stop</Button>
                      : <>
                          <Button size="sm" variant="ghost" onClick={() => { pauseJob(job.id).then(() => queryClient.invalidateQueries({ queryKey: ['project-scheduled-jobs', projectId] })) }}>Pause</Button>
                          <Button size="sm" variant="ghost" onClick={() => { deleteJob(job.id).then(() => queryClient.invalidateQueries({ queryKey: ['project-scheduled-jobs', projectId] })) }}>Cancel</Button>
                        </>
                    }
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Gate actions (current stage only) */}
      {isCurrent && gate && (
        <div className="mt-4 pt-3 border-t border-border/50 space-y-2">
          {gate.requirementText && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-text-tertiary">Gate:</span>
              <span className={gate.ok ? 'text-accent-green' : 'text-accent-yellow'}>{gate.requirementText}</span>
              {gate.ok && <CheckCircle2 className="w-3 h-3 text-accent-green" />}
            </div>
          )}
          {(gate.taskCount ?? 0) > 0 && (
            <div className="text-xs text-text-tertiary">
              {gate.doneCount} / {gate.taskCount} tasks completed
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button variant="primary" size="sm"
              onClick={() => advanceMut.mutate()}
              disabled={advanceMut.isPending || !gate.ok}>
              {advanceMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />}
              {gate.ok ? 'Approve & Advance' : 'Complete tasks to advance'}
            </Button>
            {stageKey === 'spec' ? (
              <Button variant="danger" size="sm" onClick={() => setReturnToIdeasConfirm(true)} disabled={returnToIdeasMut.isPending}>
                {returnToIdeasMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Lightbulb className="w-3.5 h-3.5 mr-1.5" />}
                Return to Ideas Lab
              </Button>
            ) : currentIdx > 0 ? (
              <Button variant="secondary" size="sm" onClick={handleSendBack} disabled={sendBackMut.isPending}>
                <Undo2 className="w-3.5 h-3.5 mr-1.5" /> Send Back
              </Button>
            ) : null}
          </div>
          {advanceMut.isSuccess && <p className="text-xs text-accent-green">✓ Stage advanced!</p>}
          {advanceMut.error && <p className="text-xs text-accent-red">{(advanceMut.error as Error).message}</p>}
          {sendBackMut.error && <p className="text-xs text-accent-red">{(sendBackMut.error as Error).message}</p>}
          {returnToIdeasMut.error && <p className="text-xs text-accent-red">{(returnToIdeasMut.error as Error).message}</p>}
        </div>
      )}

      {/* Return to Ideas Lab confirmation */}
      {returnToIdeasConfirm && (
        <ConfirmDialog
          open={true}
          title="Return to Ideas Lab"
          message="This will delete the project, all tasks, deliverables, and the project folder. The linked idea will be returned to the Ideas Lab for rework. This cannot be undone."
          confirmLabel="Return to Ideas Lab"
          onConfirm={() => { returnToIdeasMut.mutate(); setReturnToIdeasConfirm(false) }}
          onCancel={() => setReturnToIdeasConfirm(false)}
        />
      )}

      {/* Past stage summary */}
      {isPast && stageTasks.length > 0 && (
        <div className="text-xs text-accent-green flex items-center gap-1.5 mt-2">
          <CheckCircle2 className="w-3 h-3" />
          {doneTasks.length}/{stageTasks.length} tasks completed
        </div>
      )}

      {/* Dialogs */}
      <ConfirmDialog
        open={!!deleteConfirm}
        title="Delete Task"
        message={`Are you sure you want to delete "${deleteConfirm?.title}"? This cannot be undone.`}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={() => { if (deleteConfirm) { deleteMut.mutate(deleteConfirm.id); setDeleteConfirm(null) } }}
        onCancel={() => setDeleteConfirm(null)}
      />
      <ConfirmDialog
        open={!!stopConfirm}
        title="Stop running task?"
        message={`Stop "${stopConfirm?.title}"? All in-progress work will be lost — the task will reset to queued and changes will be reverted.`}
        confirmLabel="Stop and discard work"
        confirmVariant="danger"
        onConfirm={() => { if (stopConfirm) { handleStopTask(stopConfirm.id); setStopConfirm(null) } }}
        onCancel={() => setStopConfirm(null)}
      />
      <InputDialog
        open={!!rejectDialog}
        title="Reject Deliverable"
        placeholder="What needs to change?"
        submitLabel="Reject"
        submitVariant="danger"
        minLength={3}
        onSubmit={(notes) => { if (rejectDialog) { reviewMut.mutate({ id: rejectDialog, decision: 'rejected', notes }); setRejectDialog(null) } }}
        onCancel={() => setRejectDialog(null)}
      />
      {sendBackDialog && (
        <Modal open={true} onClose={() => { setSendBackDialog(false); setSendBackReason('') }} title="Send Back to Previous Stage">
          <div className="space-y-4">
            <div className="rounded-lg bg-accent-red/5 border border-accent-red/20 p-3">
              <p className="text-sm text-text-primary font-medium">Send back from <strong>{stages.find(s => s.key === currentStage)?.label ?? currentStage}</strong> to <strong>{prevStage?.label ?? 'previous stage'}</strong>?</p>
              <ul className="mt-3 text-xs text-text-secondary space-y-1.5 list-disc list-inside">
                <li>All tasks in <strong>{currentStage}</strong> will be reset to "queued"</li>
                <li>Files from this stage will be reverted to end-of-previous-stage state</li>
                <li className="text-accent-yellow">⚠️ This cannot be undone</li>
              </ul>
            </div>
            <div>
              <label className="text-xs text-text-secondary block mb-1.5">Reason (required)</label>
              <textarea
                value={sendBackReason}
                onChange={(e) => setSendBackReason(e.target.value)}
                placeholder="Why is this being sent back?"
                rows={3}
                className="w-full rounded-md bg-bg-tertiary border border-border text-xs text-text-primary px-3 py-2 focus:outline-none focus:ring-1 focus:ring-accent-cyan/50 resize-none"
              />
            </div>
            {sendBackMut.error && <p className="text-xs text-accent-red">{(sendBackMut.error as Error).message}</p>}
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => { setSendBackDialog(false); setSendBackReason('') }}>Cancel</Button>
              <Button variant="danger" size="sm"
                onClick={() => { if (sendBackReason.trim().length >= 5) { sendBackMut.mutate(sendBackReason); setSendBackDialog(false); setSendBackReason('') } }}
                disabled={sendBackMut.isPending || sendBackReason.trim().length < 5}>
                {sendBackMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                Send Back
              </Button>
            </div>
          </div>
        </Modal>
      )}
      <InputDialog
        open={!!engRejectRevertDialog}
        title="Reject & Revert"
        placeholder="Why is this being reverted? The code will be rolled back."
        submitLabel="Revert"
        submitVariant="danger"
        minLength={3}
        onSubmit={(notes) => { if (engRejectRevertDialog) { engRejectRevertMut.mutate({ taskId: engRejectRevertDialog, notes }); setEngRejectRevertDialog(null) } }}
        onCancel={() => setEngRejectRevertDialog(null)}
      />
      <InputDialog
        open={!!engRejectNotesDialog}
        title="Reject with Notes"
        placeholder="What needs to change? The code stays on disk for the agent to fix."
        submitLabel="Send Back"
        submitVariant="danger"
        minLength={3}
        onSubmit={(notes) => { if (engRejectNotesDialog) { engRejectNotesMut.mutate({ taskId: engRejectNotesDialog, notes }); setEngRejectNotesDialog(null) } }}
        onCancel={() => setEngRejectNotesDialog(null)}
      />
      <NoticeDialog
        open={!!errorNotice}
        title="Task Failed"
        message={errorNotice || ''}
        variant="error"
        onClose={() => setErrorNotice(null)}
      />
      {scheduleDialog && (
        <ScheduleDialog
          open={true}
          onClose={() => setScheduleDialog(null)}
          onScheduled={() => {
            queryClient.invalidateQueries({ queryKey: ['project-scheduled-jobs', projectId] })
          }}
          defaultType="task"
          defaultProjectId={projectId}
          defaultTaskId={scheduleDialog.taskId}
          defaultTitle={scheduleDialog.title}
        />
      )}
      {bulkScheduleOpen && (
        <ScheduleDialog
          open={true}
          onClose={() => setBulkScheduleOpen(false)}
          onScheduled={() => {
            queryClient.invalidateQueries({ queryKey: ['project-scheduled-jobs', projectId] })
          }}
          bulkMode
          bulkItems={stageTasks.filter(t => t.status === 'queued').map(t => ({
            type: 'task',
            projectId,
            taskId: t.id,
            title: t.title,
          }))}
          defaultProjectId={projectId}
        />
      )}
      {sessionViewer && (sessionViewer.isCliTask ? (
        <CliSessionDialog
          taskId={sessionViewer.taskId!}
          taskTitle={sessionViewer.taskTitle}
          attempt={sessionViewer.attempt}
          isRunning={sessionViewer.isRunning}
          onClose={() => setSessionViewer(null)}
          departmentId={sessionViewer.departmentId}
        />
      ) : (
        <SessionViewerDialog
          sessionKey={sessionViewer.sessionKey}
          taskTitle={sessionViewer.taskTitle}
          isRunning={sessionViewer.isRunning}
          onClose={() => setSessionViewer(null)}
        />
      ))}
    </div>
  )
}
