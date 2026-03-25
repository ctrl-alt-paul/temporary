/**
 * Canvas panel — right side of Ideas Lab (desktop) or Canvas tab (mobile).
 * Shows sections with fill indicators, items, inline editing, and completion percentage.
 */
import { useState, useRef, useEffect, useCallback } from 'react'
import { ChevronDown, ChevronRight, Trash2, Pin, Edit2, Check, X, Undo2, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CanvasItem, CanvasState, CanvasSection } from '@/services/IdeasService'
import { CANVAS_SECTIONS, SECTION_LABELS } from '@/services/IdeasService'

interface CanvasPanelProps {
  canvas: CanvasState
  onUpdateItem: (itemId: string, updates: Partial<CanvasItem>) => void
  onDeleteItem: (itemId: string) => void
  onAddItem?: (section: CanvasSection, content: string) => void
  /** Section IDs that just received new extractions (for flash effect) */
  flashSections?: Set<string>
  /** Compact mode for mobile */
  compact?: boolean
  /** When set, items created/updated after this timestamp get a "new" indicator */
  briefGeneratedAt?: string | null
}

/** Fill indicator dots: ●●● (rich), ●●○ (partial), ●○○ (thin), ○○○ (empty) */
function FillIndicator({ count }: { count: number }) {
  const level = count === 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 2 : 3
  return (
    <span className="flex gap-0.5 ml-2">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            'w-1.5 h-1.5 rounded-full transition-colors',
            i < level ? 'bg-accent-cyan' : 'bg-bg-active'
          )}
        />
      ))}
    </span>
  )
}

/** Completion ring — SVG circle showing overall canvas progress */
function CompletionRing({ pct }: { pct: number }) {
  const r = 14
  const circumference = 2 * Math.PI * r
  const offset = circumference - (pct / 100) * circumference
  return (
    <div className="relative w-9 h-9 shrink-0">
      <svg className="w-9 h-9 -rotate-90" viewBox="0 0 36 36">
        <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeWidth="3" className="text-bg-active" />
        <circle
          cx="18" cy="18" r={r} fill="none"
          stroke="currentColor" strokeWidth="3"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="text-accent-cyan transition-all duration-500"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold text-accent-cyan">
        {pct}%
      </span>
    </div>
  )
}

/** Auto-expanding textarea — returns a callback ref that resizes on attach and on value change */
function useAutoResize(value: string) {
  const elRef = useRef<HTMLTextAreaElement | null>(null)

  const resize = useCallback(() => {
    const el = elRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [])

  // Callback ref: fires when the textarea mounts into the DOM
  const setRef = useCallback((node: HTMLTextAreaElement | null) => {
    elRef.current = node
    if (node) {
      // Use rAF to ensure the browser has laid out the element
      requestAnimationFrame(() => {
        node.style.height = '0px'
        node.style.height = `${node.scrollHeight}px`
      })
    }
  }, [])

  // Resize on value change (for typing)
  useEffect(() => { resize() }, [value, resize])

  return setRef
}

/** Inline add form for a canvas section */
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

function CanvasItemRow({
  item,
  onUpdate,
  onDelete,
  isNewSinceBrief,
}: {
  item: CanvasItem
  onUpdate: (updates: Partial<CanvasItem>) => void
  onDelete: () => void
  isNewSinceBrief?: boolean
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

  const handleDelete = () => {
    setDeleted(true)
    // Undo window — 3 seconds
    const timer = setTimeout(() => onDelete(), 3000)
    // Store timer so undo can cancel
    ;(window as any).__canvasUndoTimer = timer
  }

  const handleUndo = () => {
    clearTimeout((window as any).__canvasUndoTimer)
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

export function CanvasPanel({ canvas, onUpdateItem, onDeleteItem, onAddItem, flashSections, compact, briefGeneratedAt }: CanvasPanelProps) {
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => {
    // Auto-expand sections that have items
    const filled = new Set<string>()
    for (const section of CANVAS_SECTIONS) {
      if ((canvas.sections[section] || []).length > 0) filled.add(section)
    }
    return filled
  })

  // Track which section has an active inline add form
  const [addingToSection, setAddingToSection] = useState<string | null>(null)

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      return next
    })
  }

  const handleStartAdd = (section: string) => {
    // Expand section if collapsed
    setExpandedSections((prev) => {
      const next = new Set(prev)
      next.add(section)
      return next
    })
    setAddingToSection(section)
  }

  const handleAddItem = (section: string, content: string) => {
    onAddItem?.(section as CanvasSection, content)
    setAddingToSection(null)
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className={cn(
        'flex items-center justify-between px-4 border-b border-border shrink-0',
        compact ? 'py-2' : 'py-3'
      )}>
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-text-primary">📋 Canvas</h2>
          <span className="text-[10px] text-text-tertiary">
            {canvas.filledSections}/{canvas.totalSections} sections
          </span>
        </div>
        <CompletionRing pct={canvas.completionPct} />
      </div>

      {/* Sections */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1.5">
        {CANVAS_SECTIONS.map((section) => {
          const items = canvas.sections[section] || []
          const isExpanded = expandedSections.has(section)
          const isFlashing = flashSections?.has(section)
          const hasBlockingItems = items.some((i) => i.blocking === 1)

          return (
            <div
              key={section}
              className={cn(
                'rounded-lg border transition-all duration-300',
                items.length === 0
                  ? 'border-dashed border-border/50'
                  : 'border-border',
                hasBlockingItems && 'border-l-[3px] border-l-accent-red',
                !hasBlockingItems && items.length > 0 && 'border-l-[3px] border-l-accent-green/60',
                isFlashing && 'border-accent-cyan shadow-glow-cyan',
              )}
            >
              <div className="flex items-center justify-between w-full">
                <button
                  onClick={() => toggleSection(section)}
                  className="flex items-center gap-2 flex-1 px-3 py-2 text-left hover:bg-bg-hover rounded-l-lg transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-text-tertiary" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
                    )}
                    <span className={cn(
                      'text-xs font-medium',
                      items.length > 0 ? 'text-text-primary' : 'text-text-tertiary'
                    )}>
                      {SECTION_LABELS[section]}
                    </span>
                    <FillIndicator count={items.length} />
                  </div>
                </button>
                <div className="flex items-center gap-2 px-3">
                  <span className="text-[10px] text-text-tertiary">
                    {items.length === 0 ? '' : `${items.length}`}
                  </span>
                  {onAddItem && (
                    <button
                      onClick={(e) => { e.stopPropagation(); handleStartAdd(section) }}
                      className="text-text-tertiary hover:text-accent-cyan p-0.5 rounded hover:bg-bg-active transition-colors"
                      title={`Add item to ${SECTION_LABELS[section]}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {isExpanded && (
                <div className="px-1 pb-2">
                  {items.length === 0 && addingToSection !== section && (
                    <p className="text-[10px] text-text-tertiary/50 px-3 py-1 italic">Nothing captured yet</p>
                  )}
                  {items.map((item) => (
                    <CanvasItemRow
                      key={item.id}
                      item={item}
                      onUpdate={(updates) => onUpdateItem(item.id, updates)}
                      onDelete={() => onDeleteItem(item.id)}
                      isNewSinceBrief={!!briefGeneratedAt && (item.created_at > briefGeneratedAt || item.updated_at > briefGeneratedAt)}
                    />
                  ))}
                  {addingToSection === section && (
                    <InlineAddForm
                      onAdd={(text) => handleAddItem(section, text)}
                      onCancel={() => setAddingToSection(null)}
                    />
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
