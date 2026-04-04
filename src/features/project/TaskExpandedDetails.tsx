/**
 * TaskExpandedDetails — expanded task row with edit form and metadata display.
 * Also exports renderEngineModelOptions helper for engine/model dropdowns.
 * @module components/project/TaskExpandedDetails
 */
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { updateTask } from '@/services/ProjectService'
import type { EngineModel } from '@/services/ProjectService'
import { formatDate } from '@/services/dateTimeFormat'
import { EngineOverrideChips } from './EngineOverrideChips'

/** Task shape expected by TaskExpandedDetails. */
interface TaskProps {
  id: string
  title: string
  description?: string
  department_id?: string
  department_name?: string
  priority: string
  task_type?: string
  status: string
  stage: string
  created_at: string
  validation_attempts?: number
  model_used?: string
  token_actual?: number
  status_reason?: string
  engine_override?: string | null
  model_override?: string | null
  started_at?: string
  updated_at?: string
  completed_at?: string
  last_session_key?: string
  last_attempt?: number
  sort_order?: number | null
}

/**
 * Renders expanded task details including metadata, status reason,
 * engine override chips, and an inline edit form for queued tasks.
 */
export function TaskExpandedDetails({ task, projectId, isCurrent }: {
  task: TaskProps; projectId: string; isCurrent: boolean;
}) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({ title: task.title, description: task.description || '', priority: task.priority })
  const canEdit = task.status === 'queued' && isCurrent

  const editMut = useMutation({
    mutationFn: (updates: Record<string, unknown>) => updateTask(task.id, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      setEditing(false)
    },
  })

  if (editing && canEdit) {
    return (
      <div className="border-t border-border/50 pt-3 space-y-2">
        <input
          type="text"
          value={editForm.title}
          onChange={e => setEditForm(prev => ({ ...prev, title: e.target.value }))}
          className="w-full bg-bg-tertiary border border-border rounded px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50"
          autoFocus
        />
        <textarea
          value={editForm.description}
          onChange={e => setEditForm(prev => ({ ...prev, description: e.target.value }))}
          placeholder="Description"
          rows={3}
          className="w-full bg-bg-tertiary border border-border rounded px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50 resize-none"
        />
        <div className="flex items-center gap-2">
          <select value={editForm.priority} onChange={e => setEditForm(prev => ({ ...prev, priority: e.target.value }))}
            className="bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:outline-none">
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <div className="flex-1" />
          <button onClick={() => setEditing(false)} className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-text-tertiary hover:text-text-primary transition-colors">
            <X className="w-3 h-3" /> Cancel
          </button>
          <button
            onClick={() => editMut.mutate(editForm)}
            disabled={editMut.isPending || !editForm.title.trim()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30 ring-1 ring-accent-cyan/30 transition-all disabled:opacity-50"
          >
            <Check className="w-3 h-3" /> {editMut.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
        {editMut.isError && <p className="text-[10px] text-accent-red">{(editMut.error as Error).message}</p>}
      </div>
    )
  }

  return (
    <div className="border-t border-border/50 pt-3">
      <div className="space-y-2">
        {task.description ? (
          <p className="text-xs text-text-secondary leading-relaxed">{task.description}</p>
        ) : (
          <p className="text-xs text-text-tertiary/50 italic">No description</p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-text-tertiary">
          {task.task_type && task.task_type !== 'feature' && <span>Type: <span className="text-text-secondary">{task.task_type}</span></span>}
          {task.model_used && <span>Model: <span className="text-text-secondary">{task.model_used}</span></span>}
          {task.token_actual ? <span>Tokens: <span className="text-text-secondary">{task.token_actual.toLocaleString()}</span></span> : null}
          {task.validation_attempts ? <span>Attempts: <span className="text-text-secondary">{task.validation_attempts}</span></span> : null}
          <span>Created: <span className="text-text-secondary">{formatDate(task.created_at)}</span></span>
        </div>
        {(task.status === 'done' || task.status === 'blocked' || task.status === 'failed') && (task.started_at || task.token_actual || task.engine_override || task.model_used) && (
          <div className="mt-1 px-2.5 py-1.5 rounded-md bg-bg-tertiary border border-border/50 text-[10px] text-text-tertiary space-y-0.5">
            <div className="font-medium text-text-secondary mb-1">Execution Summary</div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5">
              {task.engine_override && <span>Engine: <span className="text-text-secondary">{task.engine_override}</span></span>}
              {task.model_used && <span>Model: <span className="text-text-secondary">{task.model_used}</span></span>}
              {task.token_actual ? <span>Tokens: <span className="text-text-secondary">{task.token_actual.toLocaleString()}</span></span> : null}
              {task.started_at && (task.updated_at || task.completed_at) && (
                <span>Duration: <span className="text-text-secondary">
                  {(() => {
                    const end = new Date(task.completed_at || task.updated_at || task.started_at)
                    const start = new Date(task.started_at)
                    const secs = Math.round((end.getTime() - start.getTime()) / 1000)
                    if (secs < 60) return `${secs}s`
                    if (secs < 3600) return `${Math.floor(secs / 60)}m ${secs % 60}s`
                    return `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m`
                  })()}
                </span></span>
              )}
              {(task.completed_at || (task.status === 'done' && task.updated_at)) && (
                <span>Completed: <span className="text-text-secondary">{formatDate(task.completed_at || task.updated_at!)}</span></span>
              )}
            </div>
          </div>
        )}
        {task.status_reason && (
          <div className={cn(
            "mt-1 px-2.5 py-1.5 rounded-md text-[11px] leading-relaxed",
            (task.status === 'blocked' || task.status === 'failed')
              ? 'bg-accent-red/10 border border-accent-red/20 text-accent-red'
              : 'bg-bg-tertiary border border-border/50 text-text-secondary'
          )}>
            <span className="font-medium">Reason:</span> {task.status_reason}
          </div>
        )}
        {canEdit && task.department_id === 'engineering' && task.stage === 'build' && (
          <EngineOverrideChips taskId={task.id} projectId={projectId} currentEngine={task.engine_override ?? null} currentModel={task.model_override ?? null} />
        )}
        {canEdit && (
          <button
            onClick={() => { setEditForm({ title: task.title, description: task.description || '', priority: task.priority }); setEditing(true) }}
            className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-text-tertiary hover:text-accent-cyan hover:bg-accent-cyan/10 transition-colors"
          >
            <Pencil className="w-3 h-3" /> Edit
          </button>
        )}
      </div>
    </div>
  )
}

/** Render engine model options, grouping by `group` when present. */
export function renderEngineModelOptions(models: EngineModel[]) {
  const hasGroups = models.some((m: any) => m.group)
  if (!hasGroups) {
    return models.map((m: any) => <option key={m.id} value={m.id}>{m.label}</option>)
  }
  const groups: { name: string; items: EngineModel[] }[] = []
  const seen = new Map<string, number>()
  for (const m of models) {
    const g = (m as any).group || 'Other'
    if (seen.has(g)) { groups[seen.get(g)!].items.push(m) }
    else { seen.set(g, groups.length); groups.push({ name: g, items: [m] }) }
  }
  return groups.map(g => (
    <optgroup key={g.name} label={g.name}>
      {g.items.map((m: any) => <option key={m.id} value={m.id}>{m.label}</option>)}
    </optgroup>
  ))
}
