/**
 * Apply Review Dialog — review + selective apply for project chat canvas items.
 * Shows all actionable items with checkboxes, impact warnings, and apply/cancel actions.
 */
import { useState, useMemo, useEffect } from 'react'
import { CheckSquare, Square, AlertTriangle, Zap, ArrowLeft } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/utils'
import type { ProjectCanvasItem, ProjectCanvasState, ProjectChatSection, ApplyResult } from '@/services/ProjectChatService'
import { SECTION_LABELS, ACTIONABLE_SECTIONS } from '@/services/ProjectChatService'

interface ApplyReviewDialogProps {
  open: boolean
  onClose: () => void
  canvas: ProjectCanvasState
  pipelineActive: boolean
  currentStage: string
  onApply: (selectedItemIds: string[]) => Promise<ApplyResult>
}

/** Parse proposed_tasks JSON for display in review */
function parseTaskJson(content: string) {
  try {
    return JSON.parse(content) as { title: string; stage?: string; priority?: string; description?: string }
  } catch {
    return null
  }
}

export function ApplyReviewDialog({
  open,
  onClose,
  canvas,
  pipelineActive,
  currentStage,
  onApply,
}: ApplyReviewDialogProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<ApplyResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Collect all actionable items
  const actionableItems = useMemo(() => {
    const items: Array<{ item: ProjectCanvasItem; section: ProjectChatSection }> = []
    for (const section of ACTIONABLE_SECTIONS) {
      const sectionItems = canvas.sections[section] || []
      for (const item of sectionItems) {
        items.push({ item, section })
      }
    }
    return items
  }, [canvas])

  // Informational items (decisions, questions) — shown read-only
  const infoItems = useMemo(() => {
    const items: Array<{ item: ProjectCanvasItem; section: ProjectChatSection }> = []
    for (const section of ['decisions', 'questions'] as ProjectChatSection[]) {
      const sectionItems = canvas.sections[section] || []
      for (const item of sectionItems) {
        items.push({ item, section })
      }
    }
    return items
  }, [canvas])

  // Reset state and default all actionable items to selected when dialog opens
  useEffect(() => {
    if (open) {
      setSelected(new Set(actionableItems.map(({ item }) => item.id)))
      setResult(null)
      setError(null)
      setApplying(false)
    }
  }, [open, actionableItems])

  // Check for stage regression warnings
  const stageRegressionWarnings = useMemo(() => {
    const stageOrder = ['idea', 'brief', 'spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
    const currentIdx = stageOrder.indexOf(currentStage)
    const warnings: string[] = []

    const proposedTasks = canvas.sections.proposed_tasks || []
    for (const item of proposedTasks) {
      const parsed = parseTaskJson(item.content)
      if (parsed?.stage) {
        const taskIdx = stageOrder.indexOf(parsed.stage)
        if (taskIdx >= 0 && taskIdx < currentIdx) {
          warnings.push(`Adding "${parsed.title}" to ${parsed.stage} will regress project from ${currentStage}`)
        }
      }
    }
    return warnings
  }, [canvas, currentStage])

  const toggleItem = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    if (selected.size === actionableItems.length) {
      setSelected(new Set())
    } else {
      setSelected(new Set(actionableItems.map(({ item }) => item.id)))
    }
  }

  const handleApply = async () => {
    if (selected.size === 0) return
    setApplying(true)
    setError(null)
    try {
      const applyResult = await onApply(Array.from(selected))
      setResult(applyResult)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Apply failed')
    } finally {
      setApplying(false)
    }
  }

  // Success state — show what was applied
  if (result) {
    return (
      <Modal open={open} onClose={onClose} title="Changes Applied" className="max-w-xl">
        <div className="space-y-3 overflow-y-auto">
          {result.tasksCreated.length > 0 && (
            <div>
              <p className="text-xs font-medium text-accent-green mb-1">Tasks Created ({result.tasksCreated.length})</p>
              {result.tasksCreated.map((t) => (
                <p key={t.id} className="text-xs text-text-secondary pl-2">
                  [{t.stage}] {t.title}
                </p>
              ))}
            </div>
          )}
          {result.tasksRemoved.length > 0 && (
            <div>
              <p className="text-xs font-medium text-accent-red mb-1">Tasks Removed</p>
              {result.tasksRemoved.map((r, i) => (
                <p key={i} className="text-xs text-text-secondary pl-2">
                  {r.deleted ? `✓ ${r.title}` : `⚠ ${r.content?.slice(0, 60)} — ${r.reason}`}
                </p>
              ))}
            </div>
          )}
          {result.stageRegressed && (
            <div className="flex items-start gap-2 p-2 rounded bg-accent-yellow/10 border border-accent-yellow/30">
              <AlertTriangle className="w-3.5 h-3.5 text-accent-yellow shrink-0 mt-0.5" />
              <p className="text-xs text-accent-yellow">
                Project stage regressed to <strong>{result.newStage}</strong>
              </p>
            </div>
          )}
          {result.briefChanges.length > 0 && (
            <p className="text-xs text-accent-purple">
              {result.briefChanges.length} brief change(s) applied — new brief version created
              {(result as any).briefVersion && ` (v${(result as any).briefVersion.version})`}
            </p>
          )}
          <button
            onClick={onClose}
            className="w-full mt-2 px-4 py-2 rounded-lg bg-accent-cyan text-bg-primary font-medium text-sm hover:bg-accent-cyan/90 transition-colors"
          >
            Done
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal open={open} onClose={onClose} title="Review & Apply Changes" className="max-w-xl">
      <div className="flex flex-col gap-3 overflow-y-auto max-h-[60vh]">
        {/* Pipeline warning */}
        {pipelineActive && (
          <div className="flex items-start gap-2 p-2.5 rounded-lg bg-accent-red/10 border border-accent-red/30">
            <AlertTriangle className="w-4 h-4 text-accent-red shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-medium text-accent-red">Pipeline is running</p>
              <p className="text-[11px] text-text-secondary mt-0.5">Stop the pipeline before applying changes.</p>
            </div>
          </div>
        )}

        {/* Stage regression warnings */}
        {stageRegressionWarnings.length > 0 && (
          <div className="flex items-start gap-2 p-2.5 rounded-lg bg-accent-yellow/10 border border-accent-yellow/30">
            <AlertTriangle className="w-4 h-4 text-accent-yellow shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              {stageRegressionWarnings.map((w, i) => (
                <p key={i} className="text-[11px] text-accent-yellow">{w}</p>
              ))}
            </div>
          </div>
        )}

        {/* Actionable items by section */}
        {ACTIONABLE_SECTIONS.map((section) => {
          const items = canvas.sections[section] || []
          if (items.length === 0) return null

          return (
            <div key={section} className="space-y-1">
              <p className="text-xs font-medium text-text-secondary">{SECTION_LABELS[section]} ({items.length})</p>
              {items.map((item) => {
                const isSelected = selected.has(item.id)
                const taskData = section === 'proposed_tasks' ? parseTaskJson(item.content) : null

                return (
                  <button
                    key={item.id}
                    onClick={() => toggleItem(item.id)}
                    disabled={pipelineActive}
                    className={cn(
                      'w-full flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition-colors',
                      isSelected
                        ? 'border-accent-cyan/40 bg-accent-cyan/5'
                        : 'border-border/50 bg-bg-tertiary/50',
                      pipelineActive && 'opacity-50 cursor-not-allowed',
                    )}
                  >
                    {isSelected
                      ? <CheckSquare className="w-4 h-4 text-accent-cyan shrink-0 mt-0.5" />
                      : <Square className="w-4 h-4 text-text-tertiary shrink-0 mt-0.5" />
                    }
                    <div className="flex-1 min-w-0">
                      {taskData ? (
                        <>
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
                        </>
                      ) : (
                        <span className="text-xs text-text-primary">{item.content}</span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )
        })}

        {/* Informational items (read-only) */}
        {infoItems.length > 0 && (
          <div className="space-y-1 pt-1 border-t border-border/50">
            <p className="text-[10px] text-text-tertiary uppercase tracking-wide">Context (not applied)</p>
            {infoItems.map(({ item, section }) => (
              <div key={item.id} className="flex items-start gap-2 px-2.5 py-1.5">
                <span className="text-[10px] text-text-tertiary">{section === 'decisions' ? '💡' : '❓'}</span>
                <span className="text-xs text-text-secondary">{item.content}</span>
              </div>
            ))}
          </div>
        )}

        {error && (
          <p className="text-xs text-accent-red px-1">{error}</p>
        )}
      </div>

      {/* Footer */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-3 mt-2 border-t border-border shrink-0">
        <button onClick={toggleAll} className="text-xs text-text-tertiary hover:text-text-secondary transition-colors">
          {selected.size === actionableItems.length ? 'Deselect all' : 'Select all'}
          <span className="ml-1 text-text-tertiary">
            ({selected.size}/{actionableItems.length})
          </span>
        </button>
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs text-text-secondary hover:bg-bg-tertiary transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Chat
          </button>
          <button
            onClick={handleApply}
            disabled={pipelineActive || selected.size === 0 || applying}
            className={cn(
              'flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium text-sm transition-colors',
              pipelineActive || selected.size === 0
                ? 'bg-bg-active text-text-tertiary cursor-not-allowed'
                : 'bg-accent-cyan text-bg-primary hover:bg-accent-cyan/90',
            )}
          >
            <Zap className="w-3.5 h-3.5" />
            {applying ? 'Applying…' : `Apply Selected (${selected.size})`}
          </button>
        </div>
      </div>
    </Modal>
  )
}
