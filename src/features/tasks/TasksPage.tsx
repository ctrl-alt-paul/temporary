/**
 * Tasks — cross-project Kanban board.
 * Columns: Queued → In Progress → In Review → Done (+ Blocked)
 */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import {
  Plus, ListTodo, Play, Eye, CheckCircle2, AlertTriangle,
  ArrowRight, Loader2, Trash2, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  getKanbanData, createTask, transitionTask, deleteTask,
} from '@/services/TaskService'
import { listPipelineProjects } from '@/services/ProjectService'
import { listDepartments } from '@/services/DepartmentService'
import type { Task } from '@/services/TaskService'

// ─── Column Config ──────────────────────────────────────────────────────

const COLUMNS = [
  { key: 'queued',      label: 'Queued',      icon: ListTodo,      colour: 'text-text-tertiary',  bg: 'bg-bg-tertiary/50',    dot: 'bg-text-tertiary' },
  { key: 'in_progress', label: 'In Progress', icon: Play,          colour: 'text-accent-cyan',    bg: 'bg-accent-cyan/5',     dot: 'bg-accent-cyan' },
  { key: 'review',      label: 'In Review',   icon: Eye,           colour: 'text-accent-yellow',  bg: 'bg-accent-yellow/5',   dot: 'bg-accent-yellow' },
  { key: 'done',        label: 'Done',        icon: CheckCircle2,  colour: 'text-accent-green',   bg: 'bg-accent-green/5',    dot: 'bg-accent-green' },
  { key: 'blocked',     label: 'Blocked',     icon: AlertTriangle, colour: 'text-accent-red',     bg: 'bg-accent-red/5',      dot: 'bg-accent-red' },
]

const PRIORITY_CONFIG: Record<string, { label: string; colour: string }> = {
  critical: { label: 'Critical', colour: 'text-accent-red' },
  high:     { label: 'High',     colour: 'text-accent-yellow' },
  medium:   { label: 'Medium',   colour: 'text-text-tertiary' },
  low:      { label: 'Low',      colour: 'text-text-tertiary/50' },
}

const TRANSITIONS: Record<string, { label: string; to: string; icon: any }[]> = {
  queued:       [{ label: 'Start',   to: 'in_progress', icon: Play }],
  in_progress:  [{ label: 'Review',  to: 'review',      icon: Eye }, { label: 'Block', to: 'blocked', icon: AlertTriangle }],
  review:       [{ label: 'Done',    to: 'done',        icon: CheckCircle2 }, { label: 'Rework', to: 'in_progress', icon: ArrowRight }],
  blocked:      [{ label: 'Unblock', to: 'queued',      icon: ArrowRight }],
  done:         [],
}

// ─── Task Card ──────────────────────────────────────────────────────────

function TaskCard({ task, onTransition, onDelete }: {
  task: Task
  onTransition: (id: string, status: string) => void
  onDelete: (id: string) => void
}) {
  const navigate = useNavigate()
  const priority = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.medium
  const transitions = TRANSITIONS[task.status] ?? []

  return (
    <div className="rounded-lg border border-border bg-bg-secondary p-3 space-y-2 hover:border-border/80 transition-colors">
      {/* Title + priority */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <p className="text-xs font-medium text-text-primary leading-snug flex-1">{task.title}</p>
        <span className={cn('text-[10px] font-medium shrink-0', priority.colour)}>{priority.label}</span>
      </div>

      {/* Project + department */}
      <div className="flex flex-wrap items-center gap-1.5">
        {task.project_name && (
          <button
            type="button"
            onClick={() => navigate(`/projects/${task.project_id}`)}
            className="text-[10px] px-1.5 py-0.5 rounded bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 transition-colors truncate max-w-[120px]"
          >
            {task.project_name}
          </button>
        )}
        {task.department_name && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-tertiary text-text-tertiary">
            {task.department_name}
          </span>
        )}
        <span className="text-[10px] text-text-tertiary/50">{task.stage}</span>
      </div>

      {/* Actions */}
      {transitions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-border/50">
          {transitions.map(t => (
            <button
              key={t.to}
              type="button"
              onClick={() => onTransition(task.id, t.to)}
              className="flex items-center gap-1 px-2 py-1 min-h-[44px] rounded text-[10px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
            >
              <t.icon className="w-3 h-3" />
              {t.label}
            </button>
          ))}
          {task.status === 'queued' && (
            <button
              type="button"
              onClick={() => onDelete(task.id)}
              className="ml-auto min-h-[44px] min-w-[44px] p-1 rounded text-text-tertiary/30 hover:text-accent-red transition-colors flex items-center justify-center"
              title="Delete task"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Kanban Column ──────────────────────────────────────────────────────

function KanbanColumn({ config, tasks, onTransition, onDelete }: {
  config: typeof COLUMNS[number]
  tasks: Task[]
  onTransition: (id: string, status: string) => void
  onDelete: (id: string) => void
}) {
  const Icon = config.icon

  return (
    <div className={cn('flex flex-col rounded-xl p-3 min-w-[260px] sm:min-w-0', config.bg)}>
      {/* Header */}
      <div className="flex items-center gap-2 mb-3">
        <div className={cn('w-2 h-2 rounded-full', config.dot)} />
        <span className={cn('text-xs font-semibold uppercase tracking-wider', config.colour)}>{config.label}</span>
        <span className="text-[10px] text-text-tertiary ml-auto">{tasks.length}</span>
      </div>

      {/* Cards */}
      <div className="flex flex-col gap-2 flex-1">
        {tasks.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-text-tertiary/30">
            <Icon className="w-5 h-5" />
          </div>
        ) : (
          tasks.map(task => (
            <TaskCard key={task.id} task={task} onTransition={onTransition} onDelete={onDelete} />
          ))
        )}
      </div>
    </div>
  )
}

// ─── Create Task Modal ──────────────────────────────────────────────────

function CreateTaskForm({ onClose, projects, departments }: {
  onClose: () => void
  projects: Array<{ id: string; name: string; stage: string }>
  departments: Array<{ id: string; name: string }>
}) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({
    project_id: projects[0]?.id ?? '',
    title: '',
    description: '',
    department_id: '',
    stage: projects[0]?.stage ?? 'build',
    priority: 'medium',
  })

  const mutation = useMutation({
    mutationFn: () => createTask(form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      onClose()
    },
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <Card className="relative z-10 w-full sm:max-w-md p-4 sm:p-5 space-y-4 rounded-t-2xl sm:rounded-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text-primary">New Task</h3>
          <button onClick={onClose} className="min-h-[44px] min-w-[44px] p-1 text-text-tertiary hover:text-text-primary flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-text-secondary block mb-1">Project</label>
            <select value={form.project_id} onChange={e => {
              const proj = projects.find(p => p.id === e.target.value)
              setForm({ ...form, project_id: e.target.value, stage: proj?.stage ?? form.stage })
            }} className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-cyan">
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          <div>
            <label className="text-xs font-medium text-text-secondary block mb-1">Title</label>
            <input type="text" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })}
              placeholder="What needs to be done?"
              className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent-cyan" />
          </div>

          <div>
            <label className="text-xs font-medium text-text-secondary block mb-1">Description</label>
            <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}
              placeholder="Optional details…" rows={2}
              className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary resize-none focus:outline-none focus:border-accent-cyan" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">Department</label>
              <select value={form.department_id} onChange={e => setForm({ ...form, department_id: e.target.value })}
                className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-cyan">
                <option value="">Unassigned</option>
                {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-text-secondary block mb-1">Priority</label>
              <select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}
                className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-cyan">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
          <Button variant="primary" size="sm" onClick={() => mutation.mutate()} disabled={!form.title.trim() || !form.project_id || mutation.isPending}>
            {mutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Plus className="w-3.5 h-3.5 mr-1.5" />}
            Create Task
          </Button>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
        </div>
        {mutation.error && <p className="text-xs text-accent-red">{(mutation.error as Error).message}</p>}
      </Card>
    </div>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────

export default function Tasks() {
  const queryClient = useQueryClient()
  const [showCreate, setShowCreate] = useState(false)
  const [projectFilter, setProjectFilter] = useState('')
  const [deptFilter, setDeptFilter] = useState('')

  const filters: Record<string, string> = {}
  if (projectFilter) filters.project_id = projectFilter
  if (deptFilter) filters.department_id = deptFilter

  const kanbanQuery = useQuery({
    queryKey: ['kanban', projectFilter, deptFilter],
    queryFn: () => getKanbanData(filters),
    refetchInterval: 15000,
  })

  const projectsQuery = useQuery({
    queryKey: ['pipeline-projects'],
    queryFn: listPipelineProjects,
  })

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: listDepartments,
  })

  const transitionMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => transitionTask(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['kanban'] }),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteTask(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['kanban'] }),
  })

  const data = kanbanQuery.data
  const projects = projectsQuery.data?.projects ?? []
  const departments = deptsQuery.data ?? []
  const totalTasks = data?.counts?.total ?? 0

  const handleTransition = (id: string, status: string) => transitionMut.mutate({ id, status })
  const handleDelete = (id: string) => {
    if (confirm('Delete this task?')) deleteMut.mutate(id)
  }

  return (
    <PageContainer>
      <PageHeader
        title="Tasks"
        description={kanbanQuery.isLoading ? 'Loading…' : `${totalTasks} task${totalTasks !== 1 ? 's' : ''} across all projects`}
        actions={
          <Button variant="primary" size="sm" onClick={() => setShowCreate(true)} disabled={projects.length === 0}>
            <Plus className="w-4 h-4 mr-1.5" /> New Task
          </Button>
        }
      />

      {/* Filters */}
      {(projects.length > 0 || departments.length > 0) && (
        <div className="flex flex-wrap gap-2 mb-5">
          {projects.length > 1 && (
            <select value={projectFilter} onChange={e => setProjectFilter(e.target.value)}
              className="bg-bg-tertiary border border-border rounded-lg px-2.5 py-1.5 min-h-[44px] text-xs text-text-primary focus:outline-none focus:border-accent-cyan">
              <option value="">All projects</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          {departments.length > 0 && (
            <select value={deptFilter} onChange={e => setDeptFilter(e.target.value)}
              className="bg-bg-tertiary border border-border rounded-lg px-2.5 py-1.5 min-h-[44px] text-xs text-text-primary focus:outline-none focus:border-accent-cyan">
              <option value="">All departments</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
        </div>
      )}

      {/* Kanban */}
      {kanbanQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {COLUMNS.map(c => <div key={c.key} className="animate-pulse rounded-xl bg-bg-tertiary h-48" />)}
        </div>
      ) : totalTasks === 0 && !projectFilter && !deptFilter ? (
        <div className="flex flex-col items-center justify-center py-20">
          <div className="w-16 h-16 rounded-2xl bg-bg-tertiary flex items-center justify-center mb-4">
            <ListTodo className="w-8 h-8 text-text-tertiary" />
          </div>
          <p className="text-sm font-medium text-text-secondary">No tasks yet</p>
          <p className="text-xs text-text-tertiary mt-1 text-center max-w-xs">
            Create tasks to track work across your projects
          </p>
          {projects.length > 0 && (
            <Button variant="primary" size="sm" onClick={() => setShowCreate(true)} className="mt-4">
              <Plus className="w-4 h-4 mr-1.5" /> Create First Task
            </Button>
          )}
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-4 scrollbar-none sm:grid sm:grid-cols-2 lg:grid-cols-5 sm:overflow-visible">
          {COLUMNS.map(col => (
            <KanbanColumn
              key={col.key}
              config={col}
              tasks={data?.columns[col.key] ?? []}
              onTransition={handleTransition}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {/* Create modal */}
      {showCreate && (
        <CreateTaskForm
          onClose={() => setShowCreate(false)}
          projects={projects}
          departments={departments}
        />
      )}
    </PageContainer>
  )
}
