/**
 * Step 5: Verify & Apply — verify proposed changes for correctness
 * and cross-file consistency, then apply approved changes.
 */
import { VerifyChangesPanel } from './VerifyChangesPanel'
import type { VerifyChangesResult } from '@/services/OsWorkflowService'

interface Props {
  reviewId: string
  onVerificationComplete: (result: VerifyChangesResult) => void
  isVerified: boolean
  existingResult?: VerifyChangesResult | null
  progressText?: string | null
}

export function StepVerifyAndApply({ reviewId, onVerificationComplete, isVerified, existingResult, progressText }: Props) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">
        {isVerified
          ? 'Verification complete. Go back to Step 4 to approve files and apply changes.'
          : 'Verify the proposed changes are correct and cross-file consistent before applying.'}
      </p>
      <VerifyChangesPanel
        reviewId={reviewId}
        onVerificationComplete={onVerificationComplete}
        existingResult={existingResult}
        progressText={progressText}
      />
    </div>
  )
}
