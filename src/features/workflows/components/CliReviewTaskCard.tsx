// Persistent task card for CLI review operations. Shows engine/model selectors,
// start/stop controls, elapsed timer, and session transcript button.
// Used at the top of the AI Review tab — always visible regardless of step.
import { useState } from 'react'
import { Loader2, Play, Square, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui'
import { ElapsedTimer } from '@/features/project/LastActivityLabel'
import { CliSessionDialog } from '@/features/project/CliSessionDialog'
import type { EngineModel } from '@/types/project'

const CLI_ENGINES = [
  { value: 'claude-code', label: 'Claude Code' },
  { value: 'codex', label: 'Codex CLI' },
  { value: 'cursor', label: 'Cursor' },
]

interface ReviewModeOption {
  value: string
  label: string
}

interface CliReviewTaskCardProps {
  /** Card title (e.g. "Review", "Apply Changes", "Verify") */
  title: string
  /** Currently selected engine */
  engine: string
  /** Callback when engine changes */
  onEngineChange: (engine: string) => void
  /** Currently selected model */
  model: string | null
  /** Callback when model changes */
  onModelChange: (model: string | null) => void
  /** Available models for the current engine */
  engineModels: EngineModel[]
  /** Whether an operation is currently running */
  isRunning: boolean
  /** Start button handler */
  onStart: () => void
  /** Stop/cancel handler (optional — not all operations are cancellable) */
  onStop?: () => void
  /** Start button label override */
  startLabel?: string
  /** ISO timestamp of when the current operation started */
  startedAt?: string | null
  /** Server-side progress text */
  progressText?: string | null
  /** Task ID for CLI transcript viewing */
  taskId?: string | null
  /** Whether the start button should be disabled */
  disabled?: boolean
  /** Optional data-testid for the start button (used by tests) */
  startTestId?: string
  /** Review mode selector — when provided, renders a dropdown inline with engine/model */
  reviewMode?: string
  /** Callback when review mode changes */
  onReviewModeChange?: (mode: string) => void
  /** Available review mode options */
  reviewModeOptions?: ReviewModeOption[]
  /** Evidence scope selector */
  reviewScope?: string
  /** Callback when scope changes */
  onReviewScopeChange?: (scope: string) => void
  /** Available scope options */
  reviewScopeOptions?: ReviewModeOption[]
}

/** Persistent task card displayed at the top of the AI Review tab. */
export function CliReviewTaskCard({
  title,
  engine,
  onEngineChange,
  model,
  onModelChange,
  engineModels,
  isRunning,
  onStart,
  onStop,
  startLabel = 'Start',
  startedAt,
  progressText,
  taskId,
  disabled = false,
  startTestId,
  reviewMode,
  onReviewModeChange,
  reviewModeOptions,
  reviewScope,
  onReviewScopeChange,
  reviewScopeOptions,
}: CliReviewTaskCardProps) {
  const [showSession, setShowSession] = useState(false)

  return (
    <>
      <div className="rounded-xl border border-border bg-bg-secondary p-3 space-y-2.5">
        {/* Row 1: title + controls */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-semibold text-text-primary flex-shrink-0">{title}</span>

          <select
            value={engine}
            onChange={(e) => { onEngineChange(e.target.value); onModelChange(null) }}
            disabled={isRunning}
            className="text-[11px] bg-bg-tertiary text-text-primary border border-border rounded-md px-2 py-1 disabled:opacity-50"
          >
            {CLI_ENGINES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>

          <select
            value={model ?? ''}
            onChange={(e) => onModelChange(e.target.value || null)}
            disabled={isRunning}
            className="text-[11px] bg-bg-tertiary text-text-primary border border-border rounded-md px-2 py-1 min-w-[100px] disabled:opacity-50"
          >
            <option value="">Default model</option>
            {engineModels.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>

          {reviewModeOptions && onReviewModeChange && (
            <select
              value={reviewMode ?? 'default'}
              onChange={(e) => onReviewModeChange(e.target.value)}
              disabled={isRunning}
              className="text-[11px] bg-bg-tertiary text-text-primary border border-border rounded-md px-2 py-1 disabled:opacity-50"
            >
              {reviewModeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}

          {reviewScopeOptions && onReviewScopeChange && (
            <select
              value={reviewScope ?? 'recent'}
              onChange={(e) => onReviewScopeChange(e.target.value)}
              disabled={isRunning}
              className="text-[11px] bg-bg-tertiary text-text-primary border border-border rounded-md px-2 py-1 disabled:opacity-50"
            >
              {reviewScopeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}

          <div className="flex items-center gap-1.5 ml-auto">
            {isRunning && startedAt && <ElapsedTimer startedAt={startedAt} />}

            {isRunning && taskId && (
              <Button variant="secondary" size="sm" onClick={() => setShowSession(true)}>
                <MessageSquare size={12} className="mr-1" />
                Session
              </Button>
            )}

            {isRunning && onStop ? (
              <Button variant="secondary" size="sm" onClick={onStop}>
                <Square size={12} className="mr-1" />
                Stop
              </Button>
            ) : !isRunning ? (
              <Button variant="primary" size="sm" onClick={onStart} disabled={disabled} data-testid={startTestId}>
                <Play size={12} className="mr-1" />
                {startLabel}
              </Button>
            ) : null}

            {isRunning && (
              <Loader2 size={14} className="text-accent-cyan animate-spin ml-1" />
            )}
          </div>
        </div>

        {/* Row 2: progress text */}
        {progressText && (
          <p className="text-[11px] text-text-secondary">{progressText}</p>
        )}
        {isRunning && !progressText && (
          <p className="text-[11px] text-text-tertiary">Running on the server — you can close this page or switch devices.</p>
        )}
      </div>

      {showSession && taskId && (
        <CliSessionDialog
          taskId={taskId}
          taskTitle={title}
          isRunning={isRunning}
          onClose={() => setShowSession(false)}
        />
      )}
    </>
  )
}
