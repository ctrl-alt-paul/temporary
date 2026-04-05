// Shared expandable tool-call display with Wrench icon, expand/collapse toggle, and JSON input/result panes.
import { useState } from 'react'
import { Wrench, ChevronDown, ChevronUp, Terminal } from 'lucide-react'

/**
 * Props for the shared ToolCallBlock component.
 * Used by Chat, SessionViewerDialog, and CliSessionDialog.
 */
export interface ToolCallBlockProps {
  toolName: string
  input?: unknown
  result?: unknown
  /** Custom icon element to replace the default Wrench icon */
  icon?: React.ReactNode
  /** Short summary shown next to tool name (e.g. file path or command) */
  summary?: string
  /** Optional copy button element rendered in the expanded details pane */
  copyButton?: React.ReactNode
  /** Use compact styling variant (smaller text, thinner borders) */
  compact?: boolean
  /** Watch session ID for CLI session viewer button */
  watchSessionId?: string
  /** Callback to open CLI session viewer */
  onViewSession?: (sessionId: string) => void
}

const formatJson = (v: unknown): string => {
  if (v === undefined || v === null) return '—'
  try {
    return typeof v === 'string' ? v : JSON.stringify(v, null, 2)
  } catch {
    return String(v)
  }
}

/**
 * Expandable tool-call block: shows tool name with icon, expands to show JSON input/result panes.
 */
export function ToolCallBlock({
  toolName,
  input,
  result,
  icon,
  summary,
  copyButton,
  compact = false,
  watchSessionId,
  onViewSession,
}: ToolCallBlockProps) {
  const [expanded, setExpanded] = useState(false)
  const hasDetails = input !== undefined || result !== undefined

  if (compact) {
    return (
      <div className="rounded-md border border-border/50 bg-bg-tertiary/30 overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-[11px] hover:bg-bg-tertiary/50 transition-colors"
        >
          <span className="text-accent-cyan shrink-0">{icon ?? <Wrench className="w-3 h-3" />}</span>
          <span className="font-medium text-accent-cyan">{toolName}</span>
          {summary && <span className="text-text-tertiary truncate flex-1 font-mono text-[10px]">{summary}</span>}
          {input !== undefined && (
            <span className="text-text-quaternary shrink-0">
              {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </span>
          )}
        </button>
        {expanded && input !== undefined && (
          <div className="px-2.5 py-2 border-t border-border/30 text-[10px] font-mono text-text-secondary bg-bg-primary/50 max-h-40 overflow-y-auto">
            <pre className="whitespace-pre-wrap break-all">{formatJson(input)}</pre>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="mt-2 rounded-md border border-border bg-bg-secondary/50 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex-1 flex items-center justify-between gap-2 text-left text-sm hover:bg-bg-tertiary/50 transition-colors"
        >
          <span className="flex items-center gap-2 text-accent-cyan">
            <Wrench className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="font-medium">{toolName}</span>
          </span>
          {hasDetails && (
            <span className="text-text-tertiary text-xs flex items-center gap-1">
              {expanded ? (
                <>
                  Hide details <ChevronUp className="w-3 h-3" />
                </>
              ) : (
                <>
                  Show details <ChevronDown className="w-3 h-3" />
                </>
              )}
            </span>
          )}
        </button>
        {watchSessionId && onViewSession && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onViewSession(watchSessionId) }}
            className="flex items-center gap-1 text-[10px] text-accent-cyan hover:text-accent-cyan/80 transition-colors px-1.5 py-0.5 rounded border border-accent-cyan/30 hover:border-accent-cyan/60"
          >
            <Terminal className="w-3 h-3" />
            Session
          </button>
        )}
      </div>
      {expanded && hasDetails && (
        <div className="relative px-3 py-2 border-t border-border space-y-2 text-xs font-mono text-text-secondary bg-bg-primary/50">
          {copyButton && <div className="absolute top-2 right-2">{copyButton}</div>}
          {input !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Input</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-32 overflow-y-auto rounded p-2 bg-bg-tertiary">
                {formatJson(input)}
              </pre>
            </div>
          )}
          {result !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Result</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-32 overflow-y-auto rounded p-2 bg-bg-tertiary">
                {formatJson(result)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
