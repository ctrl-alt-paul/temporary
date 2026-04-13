/**
 * Canvas panel — right side of Ideas Lab (desktop) or Canvas tab (mobile).
 * Shows sections with fill indicators, items, inline editing, and completion percentage.
 */
import { useState } from 'react'
import { ChevronDown, ChevronRight, Plus, ChevronsUpDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CanvasItem, CanvasState, CanvasSection } from '@/services/IdeasService'
import { CANVAS_SECTIONS, SECTION_LABELS } from '@/services/IdeasService'
import { FillIndicator } from '@/features/ideas/FillIndicator'
import { CompletionRing } from '@/features/ideas/CompletionRing'
import { InlineAddForm } from '@/features/ideas/InlineAddForm'
import { CanvasItemRow } from '@/features/ideas/CanvasItemRow'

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

  const allExpanded = CANVAS_SECTIONS.every(s => expandedSections.has(s))
  const toggleAll = () => {
    if (allExpanded) {
      setExpandedSections(new Set())
    } else {
      setExpandedSections(new Set(CANVAS_SECTIONS))
    }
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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleAll}
            className="p-1 rounded text-text-tertiary hover:text-accent-cyan hover:bg-bg-tertiary transition-colors"
            title={allExpanded ? 'Collapse all sections' : 'Expand all sections'}
          >
            <ChevronsUpDown className="w-3.5 h-3.5" />
          </button>
          <CompletionRing pct={canvas.completionPct} />
        </div>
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
