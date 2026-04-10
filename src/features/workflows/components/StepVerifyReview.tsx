/**
 * Step 2: Verify Review — fact-check recommendations. Shows verdicts
 * as new cards referencing the originals. Updates accepted set.
 */
import { VerifyReviewPanel } from './VerifyReviewPanel'
import type { WorkflowAiRecommendation, VerifyReviewVerdict } from '@/services/OsWorkflowService'

interface Props {
  reviewId: string
  recommendations: WorkflowAiRecommendation[]
  onVerdictsReceived: (verdicts: VerifyReviewVerdict[]) => void
  verdicts: Record<string, VerifyReviewVerdict>
  progressText?: string | null
}

export function StepVerifyReview({ reviewId, recommendations, onVerdictsReceived, verdicts, progressText }: Props) {
  const verdictCount = Object.keys(verdicts).length
  const existingVerdicts = verdictCount > 0 ? Object.values(verdicts) : undefined

  return (
    <div className="space-y-4">
      {verdictCount === 0 && (
        <p className="text-sm text-text-secondary">
          Verify that each recommendation is accurate by checking it against the actual file content.
          Disputed recommendations will be automatically deselected. Refinements will be merged
          into the recommendation context when generating changes.
        </p>
      )}

      <VerifyReviewPanel
        reviewId={reviewId}
        recommendations={recommendations}
        onVerdictsReceived={onVerdictsReceived}
        existingVerdicts={existingVerdicts}
        progressText={progressText}
      />
    </div>
  )
}
