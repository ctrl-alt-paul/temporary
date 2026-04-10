/**
 * Verify Review panel — fact-checks AI recommendations against actual
 * file content. Shows Confirmed/Disputed/Needs Refinement per rec.
 *
 * Displayed inline within the ReviewReportView after the user clicks
 * "Verify Review". Model selector included.
 *
 * Pass 4.3.
 */
import { useState, useCallback } from 'react'
import { ShieldCheck, CheckCircle2, XCircle, AlertTriangle, Loader2 } from 'lucide-react'
import { Card, CardContent, Badge, Button } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { verifyReview, saveVerdicts } from '@/services/OsWorkflowService'
import type { VerifyReviewResult, VerifyReviewVerdict, WorkflowAiRecommendation } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

interface Props {
  reviewId: string
  recommendations: WorkflowAiRecommendation[]
  /** Called when verdicts are received so the parent can attach them to recs. */
  onVerdictsReceived: (verdicts: VerifyReviewVerdict[]) => void
}

const VERDICT_CONFIG = {
  confirmed:        { label: 'Confirmed',        icon: CheckCircle2,  variant: 'success' as const, text: 'text-accent-green' },
  disputed:         { label: 'Disputed',          icon: XCircle,       variant: 'error' as const,   text: 'text-accent-red' },
  needs_refinement: { label: 'Needs refinement',  icon: AlertTriangle, variant: 'warning' as const, text: 'text-accent-amber' },
  unverified:       { label: 'Unverified',         icon: ShieldCheck,   variant: 'default' as const, text: 'text-text-tertiary' },
}

export function VerifyReviewPanel({ reviewId, recommendations, onVerdictsReceived }: Props) {
  const [model, setModel] = useState<string | null>(null)
  const [isVerifying, setIsVerifying] = useState(false)
  const [result, setResult] = useState<VerifyReviewResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleVerify = useCallback(() => {
    setIsVerifying(true)
    setError(null)
    setResult(null)
    verifyReview(
      reviewId,
      {
        onDone: (res) => {
          setResult(res)
          if (res.error) setError(res.error)
          if (res.verdicts.length > 0) {
            onVerdictsReceived(res.verdicts)
            // Persist verdicts server-side so refinements survive navigation
            // and get merged into recommendations during Generate Changes
            saveVerdicts(reviewId, res.verdicts).catch(() => {})
          }
          setIsVerifying(false)
        },
        onError: (msg) => {
          setError(msg)
          setIsVerifying(false)
        },
      },
      model,
    )
  }, [reviewId, model, onVerdictsReceived])

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-accent-purple" />
            <h3 className="text-sm font-semibold text-text-primary">Verify Review</h3>
            <span className="text-[11px] text-text-tertiary">
              Fact-check {recommendations.length} recommendation{recommendations.length !== 1 ? 's' : ''} against actual file content
            </span>
          </div>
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
            <span className="text-xs text-text-tertiary">Checking each recommendation against the actual files…</span>
          </div>
        )}

        {result && result.verdicts.length > 0 && (
          <div className="space-y-2">
            <VerdictSummary verdicts={result.verdicts} />
            <ul className="space-y-2">
              {result.verdicts.map((v) => {
                const rec = recommendations.find((r) => r.id === v.recommendation_id)
                return <VerdictCard key={v.recommendation_id} verdict={v} recTitle={rec?.title ?? v.recommendation_id} />
              })}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function VerdictSummary({ verdicts }: { verdicts: VerifyReviewVerdict[] }) {
  const counts = { confirmed: 0, disputed: 0, needs_refinement: 0, unverified: 0 }
  for (const v of verdicts) counts[v.verdict] = (counts[v.verdict] ?? 0) + 1

  return (
    <div className="flex flex-wrap gap-2 py-2">
      {Object.entries(counts).filter(([, c]) => c > 0).map(([key, count]) => {
        const cfg = VERDICT_CONFIG[key as keyof typeof VERDICT_CONFIG]
        return (
          <Badge key={key} variant={cfg.variant}>
            {count} {cfg.label.toLowerCase()}
          </Badge>
        )
      })}
    </div>
  )
}

function VerdictCard({ verdict, recTitle }: { verdict: VerifyReviewVerdict; recTitle: string }) {
  const cfg = VERDICT_CONFIG[verdict.verdict]
  const Icon = cfg.icon

  return (
    <li className={cn(
      'rounded-xl border p-3 space-y-2',
      verdict.verdict === 'confirmed' && 'border-accent-green/30 bg-accent-green/5',
      verdict.verdict === 'disputed' && 'border-accent-red/30 bg-accent-red/5',
      verdict.verdict === 'needs_refinement' && 'border-accent-amber/30 bg-accent-amber/5',
      verdict.verdict === 'unverified' && 'border-border bg-bg-secondary',
    )}>
      <div className="flex items-center gap-2">
        <Icon size={14} className={cfg.text} />
        <Badge variant={cfg.variant} className="text-[10px]">{cfg.label}</Badge>
        <span className="text-xs font-medium text-text-primary">{recTitle}</span>
      </div>
      {verdict.evidence && (
        <p className="text-[11px] text-text-secondary">
          <span className="font-medium">Evidence:</span> {verdict.evidence}
        </p>
      )}
      {verdict.reasoning && (
        <p className="text-[11px] text-text-secondary">
          <span className="font-medium">Reasoning:</span> {verdict.reasoning}
        </p>
      )}
      {verdict.refinement && (
        <div className="rounded-lg bg-accent-amber/10 border border-accent-amber/20 p-2">
          <p className="text-[11px] text-text-secondary">
            <span className="font-medium text-accent-amber">Suggested refinement:</span> {verdict.refinement}
          </p>
        </div>
      )}
    </li>
  )
}
