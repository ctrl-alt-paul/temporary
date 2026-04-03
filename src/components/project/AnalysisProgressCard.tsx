/**
 * @module components/project/AnalysisProgressCard
 * Inline progress card shown while code analysis is running in ProjectChat.
 */
import { Search, X as XIcon } from 'lucide-react'

/** Analysis progress indicator with elapsed time and stop button. */
export function AnalysisProgressCard({
  elapsed, onStop,
}: {
  elapsed: number; onStop: () => void
}) {
  return (
    <div className="flex justify-start">
      <div className="bg-bg-tertiary border border-accent-cyan/20 rounded-xl px-4 py-3 max-w-[85%]">
        <div className="flex items-center gap-2 mb-1.5">
          <Search className="w-3.5 h-3.5 text-accent-cyan animate-pulse" />
          <span className="text-xs font-medium text-text-primary">Analysing codebase...</span>
          <span className="text-[10px] text-text-tertiary">({Math.round(elapsed / 1000)}s)</span>
        </div>
        <button
          onClick={onStop}
          className="text-[10px] text-text-tertiary hover:text-accent-red transition-colors flex items-center gap-1"
        >
          <XIcon className="w-3 h-3" /> Stop
        </button>
      </div>
    </div>
  )
}
