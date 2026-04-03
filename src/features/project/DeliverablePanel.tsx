/**
 * DeliverablePanel — task deliverable viewer with attempt tabs and review actions.
 * @module components/project/DeliverablePanel
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ThumbsUp, ThumbsDown, RotateCcw } from 'lucide-react'
import { Badge, StatusBadge } from '@/components/ui'
import { cn } from '@/lib/utils'
import { getTaskDeliverable } from '@/services/OrchestratorService'
import type { FileManifestEntry } from '@/services/OrchestratorService'
import { getTaskAttempts } from '@/services/TaskService'
import { renderAssistantMarkdown } from '@/lib/markdown'
import { ValidationResults } from './ValidationResults'
import { FileManifest } from './FileManifest'
import { TaskPlanPreview } from './TaskPlanPreview'

/** Props for the DeliverablePanel component. */
interface DeliverablePanelProps {
  taskId: string
  taskStatus: string
  isEngineering?: boolean
  onReview: (delId: string, decision: string, notes?: string) => void
  onReject?: (delId: string) => void
  onEngineeringApprove?: (taskId: string) => void
  onEngineeringRejectRevert?: (taskId: string) => void
  onEngineeringRejectNotes?: (taskId: string) => void
  reviewing: boolean
}

/**
 * Displays a task's deliverable content with tabbed attempt history,
 * validation results, file manifest, and review action buttons.
 */
export function DeliverablePanel({ taskId, taskStatus, isEngineering, onReview, onReject, onEngineeringApprove, onEngineeringRejectRevert, onEngineeringRejectNotes, reviewing }: DeliverablePanelProps) {
  const [activeTab, setActiveTab] = useState<'summary' | number>('summary')

  const delQuery = useQuery({
    queryKey: ['task-deliverable', taskId],
    queryFn: () => getTaskDeliverable(taskId),
  })
  const deliverable = delQuery.data

  const attemptsQuery = useQuery({
    queryKey: ['task-attempts', taskId],
    queryFn: async () => {
      try { return await getTaskAttempts(taskId) } catch { return { attempts: [] } }
    },
    enabled: !!deliverable,
  })
  const attempts: Array<{ attempt: number; status: string; cost_usd: number; tokens_output: number; result_text: string | null; session_key: string }> = attemptsQuery.data?.attempts ?? []
  const hasMultipleAttempts = attempts.length > 1

  if (delQuery.isLoading) return <div className="animate-pulse h-16 bg-bg-tertiary rounded mt-2" />
  if (!deliverable) return null

  const validationData = deliverable.validation_json ? JSON.parse(deliverable.validation_json) : null
  const filesData: FileManifestEntry[] = deliverable.files_json ? JSON.parse(deliverable.files_json) : []

  const handleReject = () => {
    onReject?.(deliverable.id)
  }

  const tabContent = activeTab === 'summary'
    ? deliverable.content
    : attempts.find(a => a.attempt === activeTab)?.result_text || '(No output recorded for this attempt)'

  return (
    <div className="mt-2 rounded-lg border border-border bg-bg-tertiary/50 overflow-hidden">
      {hasMultipleAttempts && (
        <div className="flex items-center gap-0 border-b border-border/50 bg-bg-secondary/30 px-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={cn(
              'px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors shrink-0',
              activeTab === 'summary'
                ? 'border-accent-cyan text-accent-cyan'
                : 'border-transparent text-text-tertiary hover:text-text-secondary'
            )}
          >Summary</button>
          {attempts.map(a => (
            <button
              key={a.attempt}
              type="button"
              onClick={() => setActiveTab(a.attempt)}
              className={cn(
                'px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors shrink-0 flex items-center gap-1',
                activeTab === a.attempt
                  ? 'border-accent-purple text-accent-purple'
                  : 'border-transparent text-text-tertiary hover:text-text-secondary'
              )}
            >
              Attempt {a.attempt}
              {a.status === 'completed' && <span className="text-accent-green text-[9px]">✓</span>}
              {a.status === 'failed' && <span className="text-accent-red text-[9px]">✗</span>}
              {a.cost_usd > 0 && <span className="text-text-quaternary text-[9px]">${a.cost_usd.toFixed(2)}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="px-4 py-3 max-h-[70vh] overflow-y-auto space-y-3">
        {activeTab === 'summary' && validationData?.checks && <ValidationResults checks={validationData.checks} />}
        {activeTab === 'summary' && filesData.length > 0 && <FileManifest files={filesData} />}

        {!tabContent || tabContent.trim() === '' ? (
          <p className="text-xs text-text-tertiary italic py-4 text-center">No deliverable content recorded for this task</p>
        ) : (
        <div
          className="text-sm text-text-secondary leading-relaxed whitespace-normal break-words
            [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-text-primary [&_h1]:mt-4 [&_h1]:mb-2
            [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-text-primary [&_h2]:mt-3 [&_h2]:mb-1.5
            [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-text-primary [&_h3]:mt-2 [&_h3]:mb-1
            [&_strong]:font-semibold [&_strong]:text-text-primary
            [&_p+p]:mt-2 [&_p+ul]:mt-2 [&_p+ol]:mt-2 [&_ul+p]:mt-2 [&_ol+p]:mt-2
            [&_ul]:list-disc [&_ul]:ml-5 [&_ul]:space-y-0.5
            [&_ol]:list-decimal [&_ol]:ml-5 [&_ol]:space-y-0.5
            [&_li]:text-text-secondary
            [&_code]:font-mono [&_code]:text-xs [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-bg-primary/60 [&_code]:text-text-primary [&_code]:border [&_code]:border-border/50
            [&_pre]:bg-bg-primary/60 [&_pre]:rounded-lg [&_pre]:p-3 [&_pre]:mt-2 [&_pre]:overflow-x-auto
            [&_pre_code]:text-xs [&_pre_code]:border-0 [&_pre_code]:p-0 [&_pre_code]:bg-transparent
            [&_table]:border-collapse [&_table]:mt-2 [&_table]:w-full
            [&_th]:border [&_td]:border [&_th]:border-border/50 [&_td]:border-border/50
            [&_th]:px-3 [&_td]:px-3 [&_th]:py-1.5 [&_td]:py-1.5 [&_th]:text-left [&_th]:text-text-primary [&_th]:font-medium [&_th]:text-xs
            [&_a]:text-accent-cyan [&_a]:underline [&_a]:underline-offset-2 [&_a]:decoration-accent-cyan/40 hover:[&_a]:decoration-accent-cyan/80 [&_a]:transition-colors
            [&_blockquote]:border-l-2 [&_blockquote]:border-accent-cyan/30 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-text-tertiary
            [&_hr]:border-border/50 [&_hr]:my-3"
          dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(tabContent) }}
        />
        )}

        {activeTab === 'summary' && <TaskPlanPreview content={deliverable.content} />}
      </div>
      <div className="px-3 py-1.5 border-t border-border/50 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 text-[10px] text-text-tertiary">
          {deliverable.model_used && <span className="font-mono">{deliverable.model_used}</span>}
          {deliverable.tokens_input > 0 && <span>{(deliverable.tokens_input + deliverable.tokens_output).toLocaleString()} tok</span>}
          {deliverable.cost_usd > 0 && <span>${deliverable.cost_usd.toFixed(4)}</span>}
          <StatusBadge status={deliverable.status} type="deliverable" label={deliverable.status.replace(/_/g, ' ')} className="text-[9px]" />
          {validationData && (
            <Badge variant={validationData.passed ? 'green' : 'error'} className="text-[9px]">
              {validationData.passed ? 'Validation passed' : 'Validation failed'}
            </Badge>
          )}
        </div>

        {isEngineering && deliverable.status === 'pending_review' && (
          <div className="flex gap-1">
            <button onClick={() => onEngineeringRejectRevert?.(taskId)} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-accent-red hover:bg-accent-red/10 transition-colors disabled:opacity-50">
              <RotateCcw className="w-3 h-3" /> Revert
            </button>
            <button onClick={() => onEngineeringRejectNotes?.(taskId)} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-accent-yellow hover:bg-accent-yellow/10 transition-colors disabled:opacity-50">
              <ThumbsDown className="w-3 h-3" /> Notes
            </button>
            <button onClick={() => onEngineeringApprove?.(taskId)} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20 transition-colors disabled:opacity-50">
              <ThumbsUp className="w-3 h-3" /> Approve
            </button>
          </div>
        )}

        {!isEngineering && deliverable.status === 'pending_review' && (
          <div className="flex gap-1">
            <button onClick={handleReject} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-accent-red hover:bg-accent-red/10 transition-colors disabled:opacity-50">
              <ThumbsDown className="w-3 h-3" /> Reject
            </button>
            <button onClick={() => onReview(deliverable.id, 'approved')} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20 transition-colors disabled:opacity-50">
              <ThumbsUp className="w-3 h-3" /> Approve
            </button>
          </div>
        )}
      </div>
      {deliverable.ceo_notes && (
        <div className="px-3 py-1.5 border-t border-border/50">
          <span className="text-[10px] text-text-tertiary italic">{deliverable.ceo_notes}</span>
        </div>
      )}
    </div>
  )
}
