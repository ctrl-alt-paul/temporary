/**
 * Verify Changes panel — starts a background verification job.
 * Displays existing results if already verified.
 * The polling in WorkflowAiReviewPanel handles loading results.
 */
import { useState, useCallback } from 'react'
import { ShieldCheck, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react'
import { Badge, Button } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { verifyChanges } from '@/services/OsWorkflowService'
import type { VerifyChangesResult, VerifyChangesFileVerdict } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  reviewId: string
  onVerificationComplete: (result: VerifyChangesResult) => void
  existingResult?: VerifyChangesResult | null
  progressText?: string | null
}

export function VerifyChangesPanel({ reviewId, existingResult, progressText }: Props) {
  const [model, setModel] = useState<string | null>(null)
  const [started, setStarted] = useState(false)
  const isRunning = !!progressText?.startsWith('Verifying proposed')

  const handleVerify = useCallback(async () => {
    setStarted(true)
    try {
      await verifyChanges(reviewId, model)
      // Job started — polling will pick up results
    } catch { setStarted(false) }
  }, [reviewId, model])

  const result = existingResult
  const hasResult = !!result && !result.error
  const passCount = result?.files.filter((f) => f.verdict === 'pass').length ?? 0
  const issueCount = result?.files.filter((f) => f.verdict === 'has_issues').length ?? 0
  const crossFileOk = result?.cross_file?.verdict === 'pass'

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="w-48">
          <ModelSelector value={model} onChange={setModel} placeholder="Select model" />
        </div>
        <Button variant="primary" size="sm" onClick={handleVerify} disabled={isRunning || started}>
          <ShieldCheck size={14} className="mr-1" />
          {isRunning ? 'Verifying…' : hasResult ? 'Re-verify' : 'Run Verification'}
        </Button>
      </div>

      {isRunning && (
        <div className="flex items-center gap-2 py-2">
          <Loader2 size={14} className="text-accent-cyan animate-spin" />
          <span className="text-sm text-text-tertiary">{progressText}</span>
        </div>
      )}

      {result?.error && <p className="text-xs text-accent-red">{result.error}</p>}

      {hasResult && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {passCount > 0 && <Badge variant="success">{passCount} passed</Badge>}
            {issueCount > 0 && <Badge variant="warning">{issueCount} with issues</Badge>}
            {result?.cross_file && (
              <Badge variant={crossFileOk ? 'success' : 'warning'}>
                Cross-file: {crossFileOk ? 'consistent' : 'has issues'}
              </Badge>
            )}
          </div>

          <ul className="space-y-2">
            {result!.files.map((f) => <FileVerdict key={f.definition_key} verdict={f} />)}
          </ul>

          {result?.cross_file && !crossFileOk && result.cross_file.issues.length > 0 && (
            <div className="rounded-xl border border-accent-amber/30 bg-accent-amber/5 p-3">
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle size={14} className="text-accent-amber" />
                <span className="text-xs font-semibold text-text-primary">Cross-file issues</span>
              </div>
              <ul className="space-y-1">
                {result.cross_file.issues.map((issue, i) => (
                  <li key={i} className="text-[11px] text-text-secondary">• {issue}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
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
        {isPass ? <CheckCircle2 size={14} className="text-accent-green" /> : <AlertTriangle size={14} className="text-accent-amber" />}
        <span className="text-xs font-medium text-text-primary">{verdict.definition_key}</span>
        <Badge variant={isPass ? 'success' : 'warning'} className="text-[10px]">{isPass ? 'Pass' : 'Has issues'}</Badge>
      </div>
      {verdict.issues.length > 0 && (
        <ul className="ml-5 space-y-1 mt-1">
          {verdict.issues.map((issue, i) => <li key={i} className="text-[11px] text-text-secondary">• {issue}</li>)}
        </ul>
      )}
    </li>
  )
}
