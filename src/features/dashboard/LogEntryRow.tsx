/**
 * LogEntryRow — expandable log entry row with copy-to-clipboard.
 * @module components/dashboard/LogEntryRow
 */
import { useState } from 'react'
import { ChevronDown, ChevronRight, Copy, Check } from 'lucide-react'
import { formatTime, formatDateTime } from '@/services'
import { formatLogMessage, formatLogSummary, LOG_LEVEL_STYLES } from '@/utils/dashboardUtils'
import type { LogEntry } from '@/types'

/**
 * Renders a single log entry with expandable raw JSON detail,
 * level badge, timestamp, and copy-to-clipboard button.
 */
export function LogEntryRow({ log, isExpanded, onToggle }: { log: LogEntry; isExpanded: boolean; onToggle: () => void }) {
  const [copied, setCopied] = useState(false)
  const level = (log.level ?? 'info') as keyof typeof LOG_LEVEL_STYLES
  const levelStyle = LOG_LEVEL_STYLES[level] ?? LOG_LEVEL_STYLES.info
  const dateTime = formatDateTime(log.timestamp ?? '') || formatTime(log.timestamp) || '—'
  const summary = formatLogSummary(log)
  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    navigator.clipboard.writeText(formatLogMessage(log.raw ?? log.message ?? '')).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="w-full min-w-0 border-b border-border last:border-b-0">
      <div className="flex items-stretch w-full min-w-0">
        <button type="button" onClick={onToggle} className="flex-1 min-w-0 text-left px-4 py-2 hover:bg-bg-tertiary/50 cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:ring-inset">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="shrink-0 text-text-tertiary">{isExpanded ? <ChevronDown className="w-3.5 h-3.5 inline" /> : <ChevronRight className="w-3.5 h-3.5 inline" />}</span>
            <span className="shrink-0 font-medium text-text-primary" title={log.timestamp || undefined}>{dateTime}</span>
            <span className={`shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold border ${levelStyle}`}>{(level ?? 'info').toUpperCase()}</span>
            {log.subsystem && <span className="shrink-0 text-text-tertiary text-xs">{log.subsystem}</span>}
          </div>
          <p className="mt-1 text-text-secondary break-words w-full min-w-0 text-xs">{summary}</p>
        </button>
        <button type="button" onClick={handleCopy} aria-label={copied ? 'Copied' : 'Copy log'} className="shrink-0 flex items-center justify-center px-3 text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary/50 focus:outline-none">
          {copied ? <Check className="w-4 h-4 text-accent-green" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
      {isExpanded && (
        <div className="w-full min-w-0 overflow-auto max-h-64 rounded border border-border bg-bg-tertiary/50 px-4 py-2 mb-2 font-mono text-xs">
          <pre className="whitespace-pre-wrap break-words text-text-secondary min-w-0">{formatLogMessage(log.raw ?? log.message ?? '') || '—'}</pre>
        </div>
      )}
    </div>
  )
}
