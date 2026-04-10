/**
 * Step 2: Generate Changes — single LLM call with ALL files + accepted
 * recs. Shows generate/regenerate button, progress, and notes about
 * feedback from failed verification.
 */
import { Button } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { Wand2, Loader2, CheckCircle2, RefreshCw } from 'lucide-react'

interface Props {
  acceptedCount: number
  model: string | null
  onModelChange: (model: string | null) => void
  onGenerate: () => void
  isGenerating: boolean
  progress: string
  hasChanges: boolean
  hasFeedback?: boolean
  iteration?: number
}

export function StepGenerateChanges({
  acceptedCount, model, onModelChange, onGenerate, isGenerating, progress, hasChanges, hasFeedback, iteration,
}: Props) {
  return (
    <div className="space-y-4">
      {/* Generating state */}
      {isGenerating && (
        <div className="rounded-xl border border-accent-cyan/30 bg-accent-cyan/5 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Loader2 size={16} className="text-accent-cyan animate-spin" />
            <span className="text-sm font-medium text-text-primary">Generating changes…</span>
          </div>
          <p className="text-xs text-text-secondary">{progress || 'One LLM call editing all affected files together. This runs on the server.'}</p>
          <div className="h-1 rounded-full bg-bg-tertiary overflow-hidden">
            <div className="h-full bg-accent-cyan/50 rounded-full animate-pulse" style={{ width: '60%' }} />
          </div>
        </div>
      )}

      {/* Completed — show regenerate option if there's feedback */}
      {hasChanges && !isGenerating && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-accent-green/10 border border-accent-green/20">
          <CheckCircle2 size={16} className="text-accent-green" />
          <span className="text-sm text-text-primary">
            Changes generated{iteration && iteration > 1 ? ` (iteration ${iteration})` : ''}. Diffs shown below.
          </span>
        </div>
      )}

      {/* Feedback from failed verification — show prominently */}
      {hasFeedback && !isGenerating && (
        <div className="rounded-xl border border-accent-amber/30 bg-accent-amber/5 p-4 space-y-3">
          <p className="text-sm font-semibold text-text-primary">Verification found issues in the previous attempt</p>
          <p className="text-xs text-text-secondary">
            The feedback has been recorded. Click "Regenerate" to produce new changes that address the issues.
            The LLM will see the original recommendations plus the verification feedback.
          </p>
          <div className="flex items-center gap-3">
            <div className="w-56">
              <ModelSelector value={model} onChange={onModelChange} placeholder="Same model" />
            </div>
            <Button variant="primary" size="sm" onClick={onGenerate} disabled={isGenerating}>
              <RefreshCw size={14} className="mr-1.5" />
              Regenerate with Feedback
            </Button>
          </div>
        </div>
      )}

      {/* Initial state — not yet generated, no feedback */}
      {!hasChanges && !isGenerating && !hasFeedback && (
        <>
          <p className="text-sm text-text-secondary">
            Generate the actual file edits for your {acceptedCount} accepted recommendation{acceptedCount !== 1 ? 's' : ''}.
            One LLM call sees ALL workflow files together and edits every affected file in context.
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-56">
              <ModelSelector value={model} onChange={onModelChange} placeholder="Same as review" />
            </div>
            <Button variant="primary" size="sm" onClick={onGenerate} disabled={acceptedCount === 0}>
              <Wand2 size={14} className="mr-1.5" />
              Generate Changes ({acceptedCount})
            </Button>
          </div>
          {acceptedCount === 0 && (
            <p className="text-xs text-accent-amber">Go back to Step 1 and accept some recommendations first.</p>
          )}
        </>
      )}
    </div>
  )
}
