/**
 * Verify Changes panel — checks proposed file edits for correctness
 * and cross-file consistency before approval. Shows per-file verdicts
 * and a global cross-file check.
 *
 * Displayed inline within the ChangesDiffViewer. Model selector included.
 * Required before approval (but can be bypassed with explicit override).
 *
 * Pass 4.4.
 */
import { useState, useCallback } from 'react'
import { ShieldCheck, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react'
import { Card, CardContent, Badge, Button } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { verifyChanges } from '@/services/OsWorkflowService'
import type { VerifyChangesResult, VerifyChangesFileVerdict } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  reviewId: string
  changeCount: number
  onVerificationComplete: (result: VerifyChangesResult) => void
}

export function VerifyChangesPanel({ reviewId, changeCount, onVerificationComplete }: Props) {
  const [model, setModel] = useState<string | null>(null)
  const [isVerifying, setIsVerifying] = useState(false)
  const [result, setResult] = useState<VerifyChangesResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleVerify = useCallback(() => {
    setIsVerifying(true)
    setError(null)
    setResult(null)
    verifyChanges(
      reviewId,
      {
        onDone: (res) => {
          setResult(res)
          if (res.error) setError(res.error)
          onVerificationComplete(res)
          setIsVerifying(false)
        },
        onError: (msg) => {
          setError(msg)
          setIsVerifying(false)
        },
      },
      model,
    )
  }, [reviewId, model, onVerificationComplete])

  const passCount = result?.files.filter((f) => f.verdict === 'pass').length ?? 0
  const issueCount = result?.files.filter((f) => f.verdict === 'has_issues').length ?? 0
  const crossFileOk = result?.cross_file?.verdict === 'pass'

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={16} className="text-accent-purple" />
          <h3 className="text-sm font-semibold text-text-primary">Verify Changes</h3>
          <span className="text-[11px] text-text-tertiary">
            Check {changeCount} proposed edit{changeCount !== 1 ? 's' : ''} for correctness and cross-file consistency
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="w-48">
            <ModelSelector value={model} onChange={setModel} placeholder="Select model" />
          </div>
          <Button variant="primary" size="sm" onClick={handleVerify} disabled={isVerifying}>
            <ShieldCheck size={14} className="mr-1" />
            {isVerifying ? 'Verifying…' : 'Run Verification'}
          </Button>
        </div>

        {error && <p className="text-xs text-accent-red">{error}</p>}

        {isVerifying && (
          <div className="flex items-center gap-2 py-3">
            <Loader2 size={16} className="text-accent-cyan animate-spin" />
            <span className="text-xs text-text-tertiary">Checking each proposed edit and cross-file consistency…</span>
          </div>
        )}

        {result && (
          <div className="space-y-3">
            {/* Summary */}
            <div className="flex flex-wrap gap-2">
              {passCount > 0 && <Badge variant="success">{passCount} passed</Badge>}
              {issueCount > 0 && <Badge variant="warning">{issueCount} with issues</Badge>}
              {result.cross_file && (
                <Badge variant={crossFileOk ? 'success' : 'warning'}>
                  Cross-file: {crossFileOk ? 'consistent' : 'has issues'}
                </Badge>
              )}
            </div>

            {/* Per-file verdicts */}
            <ul className="space-y-2">
              {result.files.map((f) => (
                <FileVerdict key={f.definition_key} verdict={f} />
              ))}
            </ul>

            {/* Cross-file issues */}
            {result.cross_file && !crossFileOk && result.cross_file.issues.length > 0 && (
              <div className="rounded-xl border border-accent-amber/30 bg-accent-amber/5 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle size={14} className="text-accent-amber" />
                  <span className="text-xs font-semibold text-text-primary">Cross-file consistency issues</span>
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
      </CardContent>
    </Card>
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
        {isPass ? (
          <CheckCircle2 size={14} className="text-accent-green" />
        ) : (
          <AlertTriangle size={14} className="text-accent-amber" />
        )}
        <span className="text-xs font-medium text-text-primary">{verdict.definition_key}</span>
        <Badge variant={isPass ? 'success' : 'warning'} className="text-[10px]">
          {isPass ? 'Pass' : 'Has issues'}
        </Badge>
      </div>
      {verdict.issues.length > 0 && (
        <ul className="ml-5 space-y-1 mt-1">
          {verdict.issues.map((issue, i) => (
            <li key={i} className="text-[11px] text-text-secondary">• {issue}</li>
          ))}
        </ul>
      )}
    </li>
  )
}
