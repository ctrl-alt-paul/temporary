/**
 * Step 3: Verify & Apply — verify proposed changes, then apply if clean.
 * Uses the same LlmOperationCard as other steps.
 */
import { useState, useCallback } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Button, Badge } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { LlmOperationCard } from './LlmOperationCard'
import { verifyChanges } from '@/services/OsWorkflowService'
import type { VerifyChangesResult, VerifyChangesFileVerdict } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  reviewId: string
  onVerificationComplete: (result: VerifyChangesResult) => void
  isVerified: boolean
  existingResult?: VerifyChangesResult | null
  progressText?: string | null
  sessionKey?: string | null
  engine?: string | null
  taskId?: string | null
}

export function StepVerifyAndApply({ reviewId, existingResult, progressText, sessionKey, engine, taskId }: Props) {
  const [model, setModel] = useState<string | null>(null)
  const [started, setStarted] = useState(false)
  const isRunning = !!progressText?.startsWith('Verifying')

  const handleVerify = useCallback(async () => {
    setStarted(true)
    try { await verifyChanges(reviewId, model) } catch { setStarted(false) }
  }, [reviewId, model])

  const result = existingResult

  return (
    <div className="space-y-4">
      {/* Running state */}
      {(isRunning || (started && !result)) && (
        <LlmOperationCard
          label="Verifying proposed changes…"
          progressText={progressText}
          sessionKey={sessionKey}
          engine={engine}
          taskId={taskId}
        />
      )}

      {/* Controls */}
      {!isRunning && !started && (
        <div className="flex items-center gap-3 flex-wrap">
          <div className="w-56">
            <ModelSelector value={model} onChange={setModel} placeholder="Select model" />
          </div>
          <Button variant="primary" size="sm" onClick={handleVerify}>
            <ShieldCheck size={14} className="mr-1.5" />
            {result ? 'Re-verify' : 'Verify Changes'}
          </Button>
        </div>
      )}

      {/* Results */}
      {result && !result.error && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {result.files.filter((f) => f.verdict === 'pass').length > 0 && (
              <Badge variant="success">{result.files.filter((f) => f.verdict === 'pass').length} passed</Badge>
            )}
            {result.files.filter((f) => f.verdict === 'has_issues').length > 0 && (
              <Badge variant="warning">{result.files.filter((f) => f.verdict === 'has_issues').length} with issues</Badge>
            )}
            {result.cross_file && (
              <Badge variant={result.cross_file.verdict === 'pass' ? 'success' : 'warning'}>
                Cross-file: {result.cross_file.verdict === 'pass' ? 'consistent' : 'has issues'}
              </Badge>
            )}
          </div>

          <ul className="space-y-2">
            {result.files.map((f) => (
              <FileVerdict key={f.definition_key} verdict={f} />
            ))}
          </ul>

          {(result.cross_file?.issues?.length ?? 0) > 0 && result.cross_file && (
            <div className="rounded-xl border border-accent-amber/30 bg-accent-amber/5 p-3">
              <span className="text-xs font-semibold text-text-primary">Cross-file issues</span>
              <ul className="mt-1 space-y-1">
                {result.cross_file.issues.map((issue, i) => (
                  <li key={i} className="text-[11px] text-text-secondary">• {issue}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {result?.error && <p className="text-xs text-accent-red">{result.error}</p>}
    </div>
  )
}

function FileVerdict({ verdict }: { verdict: VerifyChangesFileVerdict }) {
  const isPass = verdict.verdict === 'pass'
  return (
    <li className={cn(
      'rounded-xl border p-3',
      isPass ? 'border-accent-green/30 bg-accent-green/5' : 'border-accent-amber/30 bg-accent-amber/5',
    )}>
      <div className="flex items-center gap-2 mb-1">
        <span className="text-xs font-medium text-text-primary">{verdict.definition_key}</span>
        <Badge variant={isPass ? 'success' : 'warning'} className="text-[10px]">{isPass ? 'Pass' : 'Has issues'}</Badge>
      </div>
      {verdict.issues.length > 0 && (
        <ul className="ml-4 space-y-1">
          {verdict.issues.map((issue, i) => <li key={i} className="text-[11px] text-text-secondary">• {issue}</li>)}
        </ul>
      )}
    </li>
  )
}
