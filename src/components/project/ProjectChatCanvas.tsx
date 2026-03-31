/**
 * Project Chat canvas — right panel showing proposed changes grouped by section.
 * Sections: Proposed Tasks, Task Changes, Removals, Brief Changes, Decisions, Questions.
 */
import { useState, useRef, useEffect, useCallback } from 'react'
import { ChevronDown, ChevronRight, Trash2, Edit2, Check, X, Undo2, Plus, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProjectCanvasItem, ProjectCanvasState, ProjectChatSection } from '@/services/ProjectChatService'
import { CANVAS_SECTIONS, SECTION_LABELS, ACTIONABLE_SECTIONS } from '@/services/ProjectChatService'

// ─── Section icons (emoji labels matching phase doc) ────────────────────────

const SECTION_ICONS: Record<ProjectChatSection, string> = {
  proposed_tasks: '📋',
  task_changes: '✏️',
  removals: '🗑️',
  brief_changes: '📝',
  decisions: '💡',
  questions: '❓',
}

interface ProjectChatCanvasProps {
  canvas: ProjectCanvasState
  onUpdateItem: (itemId: string, updates: Partial<ProjectCanvasItem>) => void
  onDeleteItem: (itemId: string) => void
  onAddItem?: (section: ProjectChatSection, content: string) => void
  onReviewApply?: () => void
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
}: {
  item: ProjectCanvasItem
  section: ProjectChatSection
  onUpdate: (updates: Partial<ProjectCanvasItem>) => void
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState(item.content)
  const [deleted, setDeleted] = useState(false)
  const textareaRef = useAutoResize(editText)

  const handleSave = () => {
    if (editText.trim() && editText !== item.content) {
      onUpdate({ content: editText.trim() })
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

  // Cleanup undo timer on unmount to prevent stale deletes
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

  // Proposed tasks: structured display
  const taskData = section === 'proposed_tasks' ? parseTaskContent(item.content) : null

  return (
    <div className="group flex items-start gap-2 py-1.5 px-2 rounded hover:bg-bg-hover transition-colors">
      <div className="flex-1 min-w-0">
        {editing ? (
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
  flashSections,
  compact,
}: ProjectChatCanvasProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [addingSection, setAddingSection] = useState<ProjectChatSection | null>(null)

  const toggleSection = (section: string) => {
    setCollapsed(prev => ({ ...prev, [section]: !prev[section] }))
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
                    {items.map((item) => (
                      <CanvasItemRow
                        key={item.id}
                        item={item}
                        section={section}
                        onUpdate={(updates) => onUpdateItem(item.id, updates)}
                        onDelete={() => onDeleteItem(item.id)}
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
