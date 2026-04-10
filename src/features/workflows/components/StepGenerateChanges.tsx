/**
 * Step 3: Generate Changes — produce actual file edits from accepted
 * recommendations. Shows model selector, progress, and triggers
 * the generate-changes SSE call.
 */
import { Button } from '@/components/ui'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { Wand2, Loader2 } from 'lucide-react'

interface Props {
  acceptedCount: number
  model: string | null
  onModelChange: (model: string | null) => void
  onGenerate: () => void
  isGenerating: boolean
  progress: string
}

export function StepGenerateChanges({
  acceptedCount, model, onModelChange, onGenerate, isGenerating, progress,
}: Props) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">
        Generate the actual file edits for your {acceptedCount} accepted recommendation{acceptedCount !== 1 ? 's' : ''}.
        A separate LLM call will edit each affected file.
      </p>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="w-56">
          <ModelSelector value={model} onChange={onModelChange} placeholder="Same as review" />
        </div>
        <Button
          variant="primary" size="sm"
          onClick={onGenerate}
          disabled={isGenerating || acceptedCount === 0}
        >
          <Wand2 size={14} className="mr-1.5" />
          {isGenerating ? 'Generating…' : `Generate Changes (${acceptedCount})`}
        </Button>
      </div>

      {isGenerating && (
        <div className="flex items-center gap-2 py-2">
          <Loader2 size={14} className="text-accent-cyan animate-spin" />
          <span className="text-sm text-text-tertiary">{progress || 'Starting…'}</span>
        </div>
      )}

      {acceptedCount === 0 && (
        <p className="text-xs text-text-tertiary">
          Go back to Step 1 and accept some recommendations first.
        </p>
      )}
    </div>
  )
}
