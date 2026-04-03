/**
 * Canvas item row — displays a single canvas item with inline editing,
 * soft-delete with undo, tags (priority/severity/blocking), and action buttons.
 */

import { useState, useEffect } from 'react'
import { Trash2, Pin, Edit2, Check, X, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAutoResize } from '@/hooks/useAutoResize'
import type { CanvasItem } from '@/services/IdeasService'

/** Module-scoped undo timer — replaces the previous `(window as any).__canvasUndoTimer` pattern. */
let undoTimer: ReturnType<typeof setTimeout> | null = null

interface CanvasItemRowProps {
  item: CanvasItem
  onUpdate: (updates: Partial<CanvasItem>) => void
  onDelete: () => void
  isNewSinceBrief?: boolean
}

export function CanvasItemRow({
  item,
  onUpdate,
  onDelete,
  isNewSinceBrief,
}: CanvasItemRowProps) {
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

  const handleDelete = () => {
    setDeleted(true)
    // Undo window — 3 seconds
    undoTimer = setTimeout(() => onDelete(), 3000)
  }

  const handleUndo = () => {
    if (undoTimer) {
      clearTimeout(undoTimer)
      undoTimer = null
    }
    setDeleted(false)
  }

  // Sync edit text when item content changes externally
  useEffect(() => {
    if (!editing) setEditText(item.content)
  }, [item.content, editing])

  if (deleted) {
    return (
      <div className="flex items-center gap-2 py-1.5 px-2 rounded bg-accent-red/5 border border-accent-red/20">
        <span className="text-xs text-text-tertiary line-through flex-1 truncate">{item.content}</span>
        <button
          onClick={handleUndo}
          className="flex items-center gap-1 text-[10px] text-accent-cyan hover:text-accent-cyan/80 shrink-0"
        >
          <Undo2 className="w-3 h-3" />
          Undo
        </button>
      </div>
    )
  }

  return (
    <div className="group flex items-start gap-2 py-1.5 px-2 rounded hover:bg-bg-hover transition-colors">
      {item.source_message_id && (
        <Pin className="w-3 h-3 text-accent-cyan mt-1 shrink-0 opacity-50" />
      )}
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
              autoFocus
            />
            <button onClick={handleSave} className="text-accent-green hover:text-accent-green/80 p-0.5 self-start mt-0.5">
              <Check className="w-3.5 h-3.5" />
            </button>
            <button onClick={handleCancel} className="text-text-tertiary hover:text-text-secondary p-0.5 self-start mt-0.5">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <span className="text-xs text-text-secondary leading-relaxed">
              {item.content}
              {isNewSinceBrief && (
                <span className="inline-flex items-center ml-1.5 px-1 py-px rounded text-[9px] font-medium bg-accent-cyan/15 text-accent-cyan">new</span>
              )}
            </span>
        )}
        {/* Tags row */}
        {(item.priority || item.severity || item.blocking === 1 || item.rationale) && (
          <div className="flex flex-wrap gap-1 mt-1">
            {item.priority && (
              <span className={cn(
                'text-[10px] px-1.5 py-0.5 rounded-full font-medium',
                item.priority === 'must' ? 'bg-accent-red/15 text-accent-red' :
                item.priority === 'should' ? 'bg-accent-amber/15 text-accent-amber' :
                'bg-accent-blue/15 text-accent-blue'
              )}>
                {item.priority}
              </span>
            )}
            {item.severity && (
              <span className={cn(
                'text-[10px] px-1.5 py-0.5 rounded-full font-medium',
                item.severity === 'high' ? 'bg-accent-red/15 text-accent-red' :
                item.severity === 'medium' ? 'bg-accent-amber/15 text-accent-amber' :
                'bg-accent-green/15 text-accent-green'
              )}>
                {item.severity}
              </span>
            )}
            {item.blocking === 1 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-accent-red/15 text-accent-red animate-pulse">
                🔴 BLOCKING
              </span>
            )}
            {item.rationale && (
              <span className="text-[10px] text-text-tertiary italic truncate" title={item.rationale}>
                — {item.rationale}
              </span>
            )}
          </div>
        )}
      </div>
      {!editing && (
        <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 mt-0.5">
          <button
            onClick={() => setEditing(true)}
            className="text-text-tertiary hover:text-accent-cyan p-1 rounded hover:bg-bg-active"
            title="Edit"
          >
            <Edit2 className="w-3 h-3" />
          </button>
          <button
            onClick={handleDelete}
            className="text-text-tertiary hover:text-accent-red p-1 rounded hover:bg-bg-active"
            title="Delete"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  )
}
