/**
 * Project Chat canvas — right panel showing proposed changes grouped by section.
 * Sections: Proposed Tasks, Task Changes, Removals, Brief Changes, Decisions, Questions.
 * Phase C: drag-to-reorder proposed tasks, richer inline editing for tasks.
 */
import { useState, useRef, useEffect, useCallback } from 'react'
import { ChevronDown, ChevronRight, Trash2, Edit2, Check, X, Undo2, Plus, Zap, GripVertical, History, ChevronsUpDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProjectCanvasItem, ProjectCanvasState, ProjectChatSection } from '@/services/ProjectChatService'
import { CANVAS_SECTIONS, SECTION_LABELS } from '@/services/ProjectChatService'
import { formatDateTimeShort } from '@/services/dateTimeFormat'

// ─── Section icons (emoji labels matching phase doc) ────────────────────────

const SECTION_ICONS: Record<ProjectChatSection, string> = {
  proposed_tasks: '📋',
  task_changes: '✏️',
  removals: '🗑️',
  brief_changes: '📝',
  decisions: '💡',
  questions: '❓',
}

// Stage and priority options for the task editing form
const STAGE_OPTIONS = ['build', 'test', 'launch', 'maintain']
const PRIORITY_OPTIONS = ['low', 'medium', 'high', 'critical']

interface ProjectChatCanvasProps {
  canvas: ProjectCanvasState
  onUpdateItem: (itemId: string, updates: Partial<ProjectCanvasItem>) => void
  onDeleteItem: (itemId: string) => void
  onAddItem?: (section: ProjectChatSection, content: string) => void
  onReviewApply?: () => void
  onReorderItems?: (items: Array<{ id: string; sort_order: number }>) => void
  flashSections?: Set<string>
  compact?: boolean
}

// ─── Auto-expanding textarea helper ─────────────────────────────────────────

function useAutoResize(value: string) {
  const elRef = useRef<HTMLTextAreaElement | null>(null)

  const resize = useCallback(() => {
    const el = elRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [])

  const setRef = useCallback((node: HTMLTextAreaElement | null) => {
    elRef.current = node
    if (node) {
      requestAnimationFrame(() => {
        node.style.height = '0px'
        node.style.height = `${node.scrollHeight}px`
      })
    }
  }, [])

  useEffect(() => { resize() }, [value, resize])
  return setRef
}

// ─── Inline add form ────────────────────────────────────────────────────────

function InlineAddForm({ onAdd, onCancel }: { onAdd: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState('')
  const textareaRef = useAutoResize(text)

  const handleSubmit = () => {
    const trimmed = text.trim()
    if (trimmed) onAdd(trimmed)
    setText('')
  }

  return (
    <div className="flex gap-1 px-2 py-1">
      <textarea
        ref={textareaRef}
        className="flex-1 bg-bg-tertiary border border-accent-cyan/50 rounded px-2 py-1 text-xs text-text-primary focus:border-accent-cyan focus:outline-none resize-none overflow-hidden"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit() }
          if (e.key === 'Escape') onCancel()
        }}
        placeholder="Add an item…"
        rows={1}
        autoFocus
      />
      <button onClick={handleSubmit} className="text-accent-green hover:text-accent-green/80 p-0.5 self-start mt-0.5">
        <Check className="w-3.5 h-3.5" />
      </button>
      <button onClick={onCancel} className="text-text-tertiary hover:text-text-secondary p-0.5 self-start mt-0.5">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

// ─── Task editing form (rich fields for proposed_tasks) ─────────────────────

/** Structured editor for proposed_tasks — title, stage, priority, description */
function TaskEditForm({
  initialContent,
  onSave,
  onCancel,
}: {
  initialContent: string
  onSave: (content: string) => void
  onCancel: () => void
}) {
  let initial = { title: '', stage: 'build', priority: 'medium', description: '' }
  try {
    const parsed = JSON.parse(initialContent)
    if (parsed.title) initial = { ...initial, ...parsed }
  } catch { /* not JSON, use defaults */ }

  const [title, setTitle] = useState(initial.title)
  const [stage, setStage] = useState(initial.stage)
  const [priority, setPriority] = useState(initial.priority)
  const [description, setDescription] = useState(initial.description)
  const descRef = useAutoResize(description)

  const handleSave = () => {
    if (!title.trim()) return
    const content = JSON.stringify({ title: title.trim(), stage, priority, description: description.trim() })
    onSave(content)
  }

  return (
    <div className="space-y-2 p-2 rounded-lg bg-bg-tertiary/50 border border-accent-cyan/20">
      <input
        type="text"
        value={title}
        onChange={e => setTitle(e.target.value)}
        placeholder="Task title"
        className="w-full bg-bg-tertiary border border-border rounded px-2 py-1.5 text-xs text-text-primary focus:border-accent-cyan focus:outline-none"
        autoFocus
      />
      <div className="flex gap-2">
        <div className="flex-1">
          <label className="text-[10px] text-text-tertiary font-medium">Stage</label>
          <select
            value={stage}
            onChange={e => setStage(e.target.value)}
            className="w-full bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:border-accent-cyan focus:outline-none mt-0.5"
          >
            {STAGE_OPTIONS.map(s => (
              <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label className="text-[10px] text-text-tertiary font-medium">Priority</label>
          <select
            value={priority}
            onChange={e => setPriority(e.target.value)}
            className="w-full bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:border-accent-cyan focus:outline-none mt-0.5"
          >
            {PRIORITY_OPTIONS.map(p => (
              <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="text-[10px] text-text-tertiary font-medium">Description</label>
        <textarea
          ref={descRef}
          value={description}
          onChange={e => setDescription(e.target.value)}
          placeholder="Implementation-ready description…"
          className="w-full bg-bg-tertiary border border-border rounded px-2 py-1.5 text-xs text-text-primary focus:border-accent-cyan focus:outline-none resize-none overflow-hidden mt-0.5"
          rows={3}
        />
      </div>
      <div className="flex justify-end gap-1">
        <button onClick={onCancel} className="px-2 py-1 text-[10px] text-text-tertiary hover:text-text-secondary rounded hover:bg-bg-hover">
          Cancel
        </button>
        <button
          onClick={handleSave}
          disabled={!title.trim()}
          className="px-2 py-1 text-[10px] text-accent-cyan hover:text-accent-cyan/80 font-medium rounded hover:bg-accent-cyan/5 disabled:opacity-50"
        >
          Save
        </button>
      </div>
    </div>
  )
}

// ─── Canvas item row ────────────────────────────────────────────────────────

/** Parse proposed_tasks JSON content for display */
function parseTaskContent(content: string): { title: string; stage?: string; priority?: string; description?: string } | null {
  try {
    const parsed = JSON.parse(content)
    if (parsed.title) return parsed
  } catch { /* not JSON */ }
  return null
}

function CanvasItemRow({
  item,
  section,
  onUpdate,
  onDelete,
  isDraggable,
  onDragStart,
  onDragOver,
  onDragEnd,
  isDragOver,
}: {
  item: ProjectCanvasItem
  section: ProjectChatSection
  onUpdate: (updates: Partial<ProjectCanvasItem>) => void
  onDelete: () => void
  isDraggable?: boolean
  onDragStart?: () => void
  onDragOver?: () => void
  onDragEnd?: () => void
  isDragOver?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState(item.content)
  const [deleted, setDeleted] = useState(false)
  const textareaRef = useAutoResize(editText)
  const isTask = section === 'proposed_tasks'

  const handleSave = () => {
    if (editText.trim() && editText !== item.content) {
      onUpdate({ content: editText.trim() })
    }
    setEditing(false)
  }

  const handleTaskSave = (content: string) => {
    if (content !== item.content) {
      onUpdate({ content })
    }
    setEditing(false)
  }

  const handleCancel = () => {
    setEditText(item.content)
    setEditing(false)
  }

  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleDelete = () => {
    setDeleted(true)
    undoTimerRef.current = setTimeout(() => onDelete(), 3000)
  }

  const handleUndo = () => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current)
    undoTimerRef.current = null
    setDeleted(false)
  }

  useEffect(() => {
    return () => { if (undoTimerRef.current) clearTimeout(undoTimerRef.current) }
  }, [])

  useEffect(() => {
    if (!editing) setEditText(item.content)
  }, [item.content, editing])

  if (deleted) {
    return (
      <div className="flex items-center gap-2 py-1.5 px-2 rounded bg-accent-red/5 border border-accent-red/20">
        <span className="text-xs text-text-tertiary line-through flex-1 truncate">{getDisplayText(item, section)}</span>
        <button onClick={handleUndo} className="flex items-center gap-1 text-[10px] text-accent-cyan hover:text-accent-cyan/80 shrink-0">
          <Undo2 className="w-3 h-3" /> Undo
        </button>
      </div>
    )
  }

  const taskData = isTask ? parseTaskContent(item.content) : null

  return (
    <div
      className={cn(
        'group flex items-start gap-1 py-1.5 px-2 rounded hover:bg-bg-hover transition-colors',
        isDragOver && 'border-t-2 border-accent-cyan',
      )}
      draggable={isDraggable && !editing}
      onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; onDragStart?.() }}
      onDragOver={e => { e.preventDefault(); onDragOver?.() }}
      onDragEnd={onDragEnd}
    >
      {/* Drag handle for proposed tasks */}
      {isDraggable && !editing && (
        <div className="opacity-0 group-hover:opacity-50 cursor-grab active:cursor-grabbing shrink-0 mt-1">
          <GripVertical className="w-3 h-3 text-text-tertiary" />
        </div>
      )}

      <div className="flex-1 min-w-0">
        {editing ? (
          isTask ? (
            <TaskEditForm
              initialContent={item.content}
              onSave={handleTaskSave}
              onCancel={handleCancel}
            />
          ) : (
            <div className="flex gap-1">
              <textarea
                ref={textareaRef}
                className="flex-1 bg-bg-tertiary border border-accent-cyan/50 rounded px-2 py-1 text-xs text-text-primary focus:border-accent-cyan focus:outline-none resize-none overflow-hidden"
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSave() }
                  if (e.key === 'Escape') handleCancel()
                }}
                rows={1}
              />
              <button onClick={handleSave} className="text-accent-green p-0.5 self-start mt-0.5"><Check className="w-3.5 h-3.5" /></button>
              <button onClick={handleCancel} className="text-text-tertiary p-0.5 self-start mt-0.5"><X className="w-3.5 h-3.5" /></button>
            </div>
          )
        ) : taskData ? (
          // Structured task display
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent-cyan/10 text-accent-cyan font-medium uppercase">
                {taskData.stage || 'build'}
              </span>
              <span className="text-xs text-text-primary font-medium">{taskData.title}</span>
              {taskData.priority && taskData.priority !== 'medium' && (
                <span className={cn(
                  'text-[10px] px-1 py-0.5 rounded',
                  taskData.priority === 'high' || taskData.priority === 'critical'
                    ? 'bg-accent-red/10 text-accent-red'
                    : 'bg-bg-active text-text-tertiary',
                )}>
                  {taskData.priority}
                </span>
              )}
            </div>
            {taskData.description && (
              <p className="text-[11px] text-text-secondary mt-1 line-clamp-2">{taskData.description}</p>
            )}
          </div>
        ) : (
          <span className="text-xs text-text-primary">{item.content}</span>
        )}
      </div>
      {!editing && (
        <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <button onClick={() => setEditing(true)} className="p-0.5 text-text-tertiary hover:text-text-secondary">
            <Edit2 className="w-3 h-3" />
          </button>
          <button onClick={handleDelete} className="p-0.5 text-text-tertiary hover:text-accent-red">
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  )
}

/** Get display text for an item (handles JSON content for proposed_tasks) */
function getDisplayText(item: ProjectCanvasItem, section: ProjectChatSection): string {
  if (section === 'proposed_tasks') {
    const parsed = parseTaskContent(item.content)
    return parsed ? parsed.title : item.content.slice(0, 80)
  }
  return item.content
}

// ─── Main canvas component ──────────────────────────────────────────────────

export function ProjectChatCanvas({
  canvas,
  onUpdateItem,
  onDeleteItem,
  onAddItem,
  onReviewApply,
  onReorderItems,
  flashSections,
  compact,
}: ProjectChatCanvasProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [addingSection, setAddingSection] = useState<ProjectChatSection | null>(null)

  // Drag-to-reorder state for proposed tasks
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)

  const toggleSection = (section: string) => {
    setCollapsed(prev => ({ ...prev, [section]: !prev[section] }))
  }

  const sectionsWithItems = CANVAS_SECTIONS.filter(s => (canvas.sections[s] || []).length > 0)
  const allCollapsed = sectionsWithItems.length > 0 && sectionsWithItems.every(s => collapsed[s])
  const toggleAllSections = () => {
    const next: Record<string, boolean> = {}
    const targetState = !allCollapsed
    for (const s of sectionsWithItems) next[s] = targetState
    setCollapsed(prev => ({ ...prev, ...next }))
  }

  /** Handle drag end — reorder items and persist */
  const handleDragEnd = (_section: ProjectChatSection, items: ProjectCanvasItem[]) => {
    if (dragIdx === null || dragOverIdx === null || dragIdx === dragOverIdx) {
      setDragIdx(null)
      setDragOverIdx(null)
      return
    }

    // Compute new order
    const reordered = [...items]
    const [moved] = reordered.splice(dragIdx, 1)
    reordered.splice(dragOverIdx, 0, moved)

    // Persist new sort_order values
    const updates = reordered.map((item, idx) => ({ id: item.id, sort_order: idx }))
    if (onReorderItems) {
      onReorderItems(updates)
    } else {
      // Fallback: update each item individually
      for (const u of updates) {
        onUpdateItem(u.id, { sort_order: u.sort_order } as any)
      }
    }

    setDragIdx(null)
    setDragOverIdx(null)
  }

  return (
    <div className={cn('flex flex-col h-full', compact ? 'text-xs' : '')}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border shrink-0">
        <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
          Change Canvas
          {canvas.totalItems > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent-cyan/10 text-accent-cyan font-medium">
              {canvas.totalItems}
            </span>
          )}
        </h3>
        {sectionsWithItems.length > 0 && (
          <button
            type="button"
            onClick={toggleAllSections}
            className="p-1 rounded text-text-tertiary hover:text-accent-cyan hover:bg-bg-tertiary transition-colors"
            title={allCollapsed ? 'Expand all sections' : 'Collapse all sections'}
          >
            <ChevronsUpDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Sections */}
      <div className="flex-1 overflow-y-auto px-1 py-2 space-y-1">
        {canvas.totalItems === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs text-text-tertiary">
              Canvas is empty. Chat with Dex about this project and proposed changes will appear here.
            </p>
          </div>
        ) : (
          CANVAS_SECTIONS.map((section) => {
            const items = canvas.sections[section] || []
            if (items.length === 0) return null
            const isCollapsed = collapsed[section]
            const isFlashing = flashSections?.has(section)
            const isDraggableSection = section === 'proposed_tasks'

            return (
              <div
                key={section}
                className={cn(
                  'rounded-lg border border-border/50 overflow-hidden transition-all',
                  isFlashing && 'border-accent-cyan shadow-glow-cyan',
                )}
              >
                {/* Section header */}
                <button
                  onClick={() => toggleSection(section)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-bg-hover transition-colors"
                >
                  {isCollapsed
                    ? <ChevronRight className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                    : <ChevronDown className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                  }
                  <span className="text-sm shrink-0">{SECTION_ICONS[section]}</span>
                  <span className="text-xs font-medium text-text-primary flex-1">{SECTION_LABELS[section]}</span>
                  <span className="text-[10px] text-text-tertiary">{items.length}</span>
                </button>

                {/* Items */}
                {!isCollapsed && (
                  <div className="px-1 pb-1.5 space-y-0.5">
                    {items.map((item, idx) => (
                      <CanvasItemRow
                        key={item.id}
                        item={item}
                        section={section}
                        onUpdate={(updates) => onUpdateItem(item.id, updates)}
                        onDelete={() => onDeleteItem(item.id)}
                        isDraggable={isDraggableSection}
                        onDragStart={() => setDragIdx(idx)}
                        onDragOver={() => setDragOverIdx(idx)}
                        onDragEnd={() => handleDragEnd(section, items)}
                        isDragOver={isDraggableSection && dragOverIdx === idx && dragIdx !== idx}
                      />
                    ))}
                    {/* Inline add */}
                    {onAddItem && addingSection === section ? (
                      <InlineAddForm
                        onAdd={(text) => { onAddItem(section, text); setAddingSection(null) }}
                        onCancel={() => setAddingSection(null)}
                      />
                    ) : onAddItem && (
                      <button
                        onClick={() => setAddingSection(section)}
                        className="flex items-center gap-1 px-2 py-1 text-[10px] text-text-tertiary hover:text-accent-cyan transition-colors"
                      >
                        <Plus className="w-3 h-3" /> Add
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Applied history — collapsed by default */}
      {canvas.appliedItems && canvas.appliedItems.length > 0 && (
        <div className="px-1 pb-1">
          <button
            onClick={() => toggleSection('__applied__')}
            className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-bg-hover transition-colors rounded-lg border border-border/30"
          >
            {collapsed['__applied__']
              ? <ChevronRight className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
              : <ChevronDown className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
            }
            <History className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
            <span className="text-xs font-medium text-text-tertiary flex-1">Applied</span>
            <span className="text-[10px] text-text-tertiary">{canvas.appliedItems.length}</span>
          </button>
          {!collapsed['__applied__'] && (
            <div className="mt-1 px-1 space-y-0.5">
              {canvas.appliedItems.map((item) => {
                const taskData = item.section === 'proposed_tasks' ? parseTaskContent(item.content) : null
                const appliedDate = item.applied_at
                  ? formatDateTimeShort(item.applied_at)
                  : ''
                return (
                  <div key={item.id} className="flex items-start gap-2 py-1.5 px-2 rounded opacity-50">
                    <span className="text-sm shrink-0">{SECTION_ICONS[item.section]}</span>
                    <div className="flex-1 min-w-0">
                      {taskData ? (
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] px-1 py-0.5 rounded bg-accent-cyan/10 text-accent-cyan uppercase">{taskData.stage || 'build'}</span>
                            <span className="text-xs text-text-secondary font-medium truncate">{taskData.title}</span>
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-text-secondary line-clamp-2">{item.content}</span>
                      )}
                      {appliedDate && <span className="text-[10px] text-text-tertiary">{appliedDate}</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Review & Apply button */}
      {canvas.actionableCount > 0 && onReviewApply && (
        <div className="px-3 py-2 border-t border-border shrink-0">
          <button
            onClick={onReviewApply}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-accent-cyan text-bg-primary font-medium text-sm hover:bg-accent-cyan/90 transition-colors"
          >
            <Zap className="w-4 h-4" />
            Review & Apply ({canvas.actionableCount})
          </button>
        </div>
      )}
    </div>
  )
}
