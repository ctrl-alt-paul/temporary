/**
 * Canvas panel — right side of Ideas Lab. Shows sections with fill indicators,
 * items, inline editing, and completion percentage.
 */
import { useState } from 'react'
import { ChevronDown, ChevronRight, Trash2, Pin, Edit2, Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CanvasItem, CanvasState } from '@/services/IdeasService'
import { CANVAS_SECTIONS, SECTION_LABELS } from '@/services/IdeasService'

interface CanvasPanelProps {
  canvas: CanvasState
  onUpdateItem: (itemId: string, updates: Partial<CanvasItem>) => void
  onDeleteItem: (itemId: string) => void
  /** Section IDs that just received new extractions (for flash effect) */
  flashSections?: Set<string>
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
            'w-1.5 h-1.5 rounded-full',
            i < level ? 'bg-accent-cyan' : 'bg-bg-active'
          )}
        />
      ))}
    </span>
  )
}

function CanvasItemRow({
  item,
  onUpdate,
  onDelete,
}: {
  item: CanvasItem
  onUpdate: (updates: Partial<CanvasItem>) => void
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState(item.content)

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

  return (
    <div className="group flex items-start gap-2 py-1.5 px-2 rounded hover:bg-bg-hover transition-colors">
      {item.source_message_id && (
        <Pin className="w-3 h-3 text-accent-cyan mt-1 shrink-0 opacity-50" />
      )}
      <div className="flex-1 min-w-0">
        {editing ? (
          <div className="flex gap-1">
            <input
              type="text"
              className="flex-1 bg-bg-tertiary border border-border rounded px-2 py-0.5 text-xs text-text-primary focus:border-accent-cyan focus:outline-none"
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave()
                if (e.key === 'Escape') handleCancel()
              }}
              autoFocus
            />
            <button onClick={handleSave} className="text-accent-green hover:text-accent-green/80">
              <Check className="w-3.5 h-3.5" />
            </button>
            <button onClick={handleCancel} className="text-text-tertiary hover:text-text-secondary">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <span className="text-xs text-text-secondary">{item.content}</span>
        )}
        <div className="flex gap-1.5 mt-0.5">
          {item.priority && (
            <span className={cn(
              'text-[10px] px-1 rounded',
              item.priority === 'must' ? 'bg-accent-red/15 text-accent-red' :
              item.priority === 'should' ? 'bg-accent-amber/15 text-accent-amber' :
              'bg-accent-blue/15 text-accent-blue'
            )}>
              {item.priority}
            </span>
          )}
          {item.severity && (
            <span className={cn(
              'text-[10px] px-1 rounded',
              item.severity === 'high' ? 'bg-accent-red/15 text-accent-red' :
              item.severity === 'medium' ? 'bg-accent-amber/15 text-accent-amber' :
              'bg-accent-green/15 text-accent-green'
            )}>
              {item.severity}
            </span>
          )}
          {item.blocking === 1 && (
            <span className="text-[10px] px-1 rounded bg-accent-red/15 text-accent-red">BLOCKING</span>
          )}
        </div>
      </div>
      {!editing && (
        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <button
            onClick={() => setEditing(true)}
            className="text-text-tertiary hover:text-accent-cyan"
            title="Edit"
          >
            <Edit2 className="w-3 h-3" />
          </button>
          <button
            onClick={onDelete}
            className="text-text-tertiary hover:text-accent-red"
            title="Delete"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  )
}

export function CanvasPanel({ canvas, onUpdateItem, onDeleteItem, flashSections }: CanvasPanelProps) {
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      return next
    })
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
        <h2 className="text-sm font-semibold text-text-primary">📋 Canvas</h2>
        <span className="text-xs font-medium text-accent-cyan">{canvas.completionPct}%</span>
      </div>

      {/* Sections */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1">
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
                items.length === 0 ? 'border-dashed border-border' : 'border-border',
                hasBlockingItems && 'border-l-[3px] border-l-accent-red',
                !hasBlockingItems && items.length > 0 && 'border-l-[3px] border-l-accent-green',
                isFlashing && 'border-accent-cyan shadow-glow-cyan',
              )}
            >
              <button
                onClick={() => toggleSection(section)}
                className="flex items-center justify-between w-full px-3 py-2 text-left hover:bg-bg-hover rounded-lg transition-colors"
              >
                <div className="flex items-center gap-2">
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 text-text-tertiary" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
                  )}
                  <span className="text-xs font-medium text-text-primary">
                    {SECTION_LABELS[section]}
                  </span>
                  <FillIndicator count={items.length} />
                </div>
                <span className="text-[10px] text-text-tertiary">
                  {items.length === 0 ? '' : `${items.length} item${items.length > 1 ? 's' : ''}`}
                </span>
              </button>

              {isExpanded && (
                <div className="px-1 pb-2">
                  {items.length === 0 ? (
                    <p className="text-[10px] text-text-tertiary px-3 py-1">Nothing captured yet</p>
                  ) : (
                    items.map((item) => (
                      <CanvasItemRow
                        key={item.id}
                        item={item}
                        onUpdate={(updates) => onUpdateItem(item.id, updates)}
                        onDelete={() => onDeleteItem(item.id)}
                      />
                    ))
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
