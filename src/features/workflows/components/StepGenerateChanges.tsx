/**
 * Step 3: Generate Changes — produce actual file edits from accepted
 * recommendations. Shows model selector, progress card with live
 * activity indicator during generation.
 */
import { Button } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { Wand2, Loader2, CheckCircle2 } from 'lucide-react'

interface Props {
  acceptedCount: number
  model: string | null
  onModelChange: (model: string | null) => void
  onGenerate: () => void
  isGenerating: boolean
  progress: string
  hasChanges: boolean
}

export function StepGenerateChanges({
  acceptedCount, model, onModelChange, onGenerate, isGenerating, progress, hasChanges,
}: Props) {
  return (
    <div className="space-y-4">
      {/* Completed state */}
      {hasChanges && !isGenerating && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-accent-green/10 border border-accent-green/20">
          <CheckCircle2 size={16} className="text-accent-green" />
          <span className="text-sm text-text-primary">Changes generated. View them in the <strong>Proposed</strong> step.</span>
        </div>
      )}

      {/* Generating state — prominent progress card */}
      {isGenerating && (
        <div className="rounded-xl border border-accent-cyan/30 bg-accent-cyan/5 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Loader2 size={16} className="text-accent-cyan animate-spin" />
            <span className="text-sm font-medium text-text-primary">Generating file changes…</span>
          </div>
          <p className="text-xs text-text-secondary">{progress || 'Starting — this may take several minutes as each file is edited individually.'}</p>
          <div className="h-1 rounded-full bg-bg-tertiary overflow-hidden">
            <div className="h-full bg-accent-cyan/50 rounded-full animate-pulse" style={{ width: '60%' }} />
          </div>
          <p className="text-[10px] text-text-tertiary">This runs on the server — you can close this page, switch devices, or come back later. Progress updates automatically.</p>
        </div>
      )}

      {/* Controls */}
      {!hasChanges && !isGenerating && (
        <>
          <p className="text-sm text-text-secondary">
            Generate the actual file edits for your {acceptedCount} accepted recommendation{acceptedCount !== 1 ? 's' : ''}.
            A separate LLM call will edit each affected file. This may take several minutes.
          </p>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-56">
              <ModelSelector value={model} onChange={onModelChange} placeholder="Same as review" />
            </div>
            <Button
              variant="primary" size="sm"
              onClick={onGenerate}
              disabled={acceptedCount === 0}
            >
              <Wand2 size={14} className="mr-1.5" />
              Generate Changes ({acceptedCount})
            </Button>
          </div>

          {acceptedCount === 0 && (
            <p className="text-xs text-accent-amber">Go back to the Review step and accept some recommendations first.</p>
          )}
        </>
      )}
    </div>
  )
}
