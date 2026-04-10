/**
 * Step 1: Review — shows the LLM operation card during streaming,
 * then the summary report and recommendations once complete.
 */
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { LlmOperationCard } from './LlmOperationCard'
import { ReviewRecommendations } from './ReviewRecommendations'
import type { WorkflowAiReviewResult, OsWorkflowDetail, VerifyReviewVerdict } from '@/services/OsWorkflowService'

interface Props {
  isStreaming: boolean
  streamText: string
  streamError: string | null
  result: (WorkflowAiReviewResult & { report_markdown?: string; session_key?: string }) | null
  workflow: OsWorkflowDetail
  accepted: Set<string>
  toggleAccepted: (id: string) => void
  verdicts: Record<string, VerifyReviewVerdict>
  startedAt?: string | null
  sessionKey?: string | null
}

export function StepReview({
  isStreaming, streamText, streamError, result, workflow,
  accepted, toggleAccepted, verdicts, startedAt, sessionKey,
}: Props) {
  if (isStreaming) {
    return (
      <div className="space-y-3">
        <LlmOperationCard
          label={`Reviewing ${workflow.title}…`}
          startedAt={startedAt}
          sessionKey={sessionKey}
        />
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
      {result.report_markdown && (
        <div className="rounded-xl border border-border bg-bg-secondary p-4">
          <AssistantMarkdown text={result.report_markdown} />
        </div>
      )}
      {recs.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-text-primary mb-3">
            Recommendations
            <span className="text-text-tertiary font-normal ml-2">{accepted.size} of {recs.length} accepted</span>
          </h3>
          <ReviewRecommendations
            recommendations={recs} workflow={workflow}
            accepted={accepted} toggleAccepted={toggleAccepted} verdicts={verdicts}
          />
        </div>
      )}
      {recs.length === 0 && (
        <p className="text-sm text-text-tertiary py-4">No issues found. The workflow looks healthy.</p>
      )}
    </div>
  )
}
