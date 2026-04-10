/**
 * Step 4: Proposed Changes — shows per-file diffs with approve/reject.
 * User reviews each file's changes before proceeding to verification.
 */
import { ChangesDiffViewer } from './ChangesDiffViewer'
import type { GenerateChangesResponse } from '@/services/OsWorkflowService'

interface Props {
  changes: GenerateChangesResponse
  onApprove: (ids: string[]) => Promise<void>
  isApproving: boolean
  isVerified: boolean
}

export function StepProposedChanges({ changes, onApprove, isApproving, isVerified }: Props) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">
        Review each file's proposed changes. Approve or reject individual files,
        then proceed to Step 5 to verify before applying.
      </p>
      <ChangesDiffViewer
        changes={changes}
        onBack={() => {}}
        onApprove={onApprove}
        isApproving={isApproving}
        isVerified={isVerified}
      />
    </div>
  )
}
