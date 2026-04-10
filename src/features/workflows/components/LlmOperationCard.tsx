/**
 * Shared loading card for all LLM operations. Shows:
 *   - Spinner + operation label
 *   - Elapsed timer
 *   - Session button (opens CliSessionDialog for CLI engines, SessionViewerDialog for gateway)
 *   - Progress text from server
 *
 * Used identically on every step that runs an LLM call.
 */
import { useState } from 'react'
import { Loader2, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui'
import { ElapsedTimer } from '@/features/project/LastActivityLabel'
import { SessionViewerDialog } from '@/features/project/SessionViewerDialog'
import { CliSessionDialog } from '@/features/project/CliSessionDialog'

const CLI_ENGINES = new Set(['claude-code', 'codex', 'cursor'])

interface Props {
  /** What operation is running */
  label: string
  /** When the operation started (ISO string) */
  startedAt?: string | null
  /** Server-side progress text, polled every 5s */
  progressText?: string | null
  /** Gateway session key for viewing the LLM conversation */
  sessionKey?: string | null
  /** Engine type — determines which dialog to open */
  engine?: string | null
  /** Task ID for CLI transcript viewing (e.g. 'review-abc12345') */
  taskId?: string | null
}

export function LlmOperationCard({ label, startedAt, progressText, sessionKey, engine, taskId }: Props) {
  const [showSession, setShowSession] = useState(false)

  const isCliEngine = engine ? CLI_ENGINES.has(engine) : false
  const hasSession = isCliEngine ? !!taskId : !!sessionKey

  return (
    <>
      <div className="rounded-xl border border-accent-cyan/30 bg-accent-cyan/5 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Loader2 size={16} className="text-accent-cyan animate-spin" />
            <span className="text-sm font-medium text-text-primary">{label}</span>
          </div>
          <div className="flex items-center gap-2">
            {startedAt && <ElapsedTimer startedAt={startedAt} />}
            {hasSession && (
              <Button variant="secondary" size="sm" onClick={() => setShowSession(true)}>
                <MessageSquare size={14} className="mr-1" />
                Session
              </Button>
            )}
          </div>
        </div>
        {progressText && (
          <p className="text-xs text-text-secondary">{progressText}</p>
        )}
        {!progressText && (
          <p className="text-xs text-text-tertiary">This runs on the server — you can close this page or switch devices.</p>
        )}
      </div>

      {showSession && isCliEngine && taskId && (
        <CliSessionDialog
          taskId={taskId}
          taskTitle={label}
          isRunning
          onClose={() => setShowSession(false)}
        />
      )}

      {showSession && !isCliEngine && sessionKey && (
        <SessionViewerDialog
          sessionKey={sessionKey}
          taskTitle={label}
          isRunning
          onClose={() => setShowSession(false)}
        />
      )}
    </>
  )
}
