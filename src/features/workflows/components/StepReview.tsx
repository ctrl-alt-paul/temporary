/**
 * Step 1: Review — shows the summary report and recommendations.
 * This is the review output. User reads and accepts/dismisses recs.
 */
import { Loader2 } from 'lucide-react'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { ReviewRecommendations } from './ReviewRecommendations'
import type { WorkflowAiReviewResult, OsWorkflowDetail, VerifyReviewVerdict } from '@/services/OsWorkflowService'

interface Props {
  isStreaming: boolean
  streamText: string
  streamError: string | null
  result: (WorkflowAiReviewResult & { report_markdown?: string }) | null
  workflow: OsWorkflowDetail
  accepted: Set<string>
  toggleAccepted: (id: string) => void
  verdicts: Record<string, VerifyReviewVerdict>
}

export function StepReview({
  isStreaming, streamText, streamError, result, workflow, accepted, toggleAccepted, verdicts,
}: Props) {
  if (isStreaming) {
    return (
      <div className="space-y-3">
        {!streamText && (
          <div className="flex items-center gap-2 py-4">
            <Loader2 size={16} className="text-accent-cyan animate-spin" />
            <span className="text-sm text-text-tertiary">Reviewing {workflow.title}…</span>
          </div>
        )}
        {streamText && (
          <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3 max-h-60 overflow-auto">
            <AssistantMarkdown text={streamText} variant="secondary" />
          </div>
        )}
      </div>
    )
  }

  if (streamError) {
    return <p className="text-sm text-accent-red py-4">{streamError}</p>
  }

  if (!result) return null

  const recs = result.recommendations ?? []

  return (
    <div className="space-y-5">
      {/* Summary report */}
      {result.report_markdown && (
        <div className="rounded-xl border border-border bg-bg-secondary p-4">
          <AssistantMarkdown text={result.report_markdown} />
        </div>
      )}

      {/* Recommendations */}
      {recs.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-text-primary mb-3">
            Recommendations
            <span className="text-text-tertiary font-normal ml-2">{accepted.size} of {recs.length} accepted</span>
          </h3>
          <ReviewRecommendations
            recommendations={recs}
            workflow={workflow}
            accepted={accepted}
            toggleAccepted={toggleAccepted}
            verdicts={verdicts}
          />
        </div>
      )}

      {recs.length === 0 && (
        <p className="text-sm text-text-tertiary py-4">No issues found. The workflow looks healthy.</p>
      )}
    </div>
  )
}
