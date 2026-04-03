import { useEffect, useRef, useState, useCallback } from 'react'
import { RefreshCw, ArrowDownToLine, Trash2, Pause, Play, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'

const POLL_INTERVAL = 3000
const DEFAULT_LINES = 200
const SINCE_KEY = 'ps-logs-since'

function getSavedSince(): string | null {
  try { return sessionStorage.getItem(SINCE_KEY) } catch { return null }
}

function setSavedSince(ts: string | null) {
  try {
    if (ts) sessionStorage.setItem(SINCE_KEY, ts)
    else sessionStorage.removeItem(SINCE_KEY)
  } catch { /* storage unavailable */ }
}

interface LogsPanelProps {
  /** Only poll when the tab is visible */
  active?: boolean
}

export default function LogsPanel({ active = true }: LogsPanelProps) {
  const [logs, setLogs] = useState('')
  const [follow, setFollow] = useState(true)
  const [loading, setLoading] = useState(false)
  const [sinceTs, setSinceTs] = useState<string | null>(getSavedSince)
  const containerRef = useRef<HTMLPreElement>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchLogs = useCallback(async () => {
    try {
      const since = sinceTs || '1h ago'
      const res = await fetch(`/api/ps-logs?lines=${DEFAULT_LINES}&since=${encodeURIComponent(since)}`)
      if (!res.ok) return
      const data = await res.json()
      setLogs(data.logs || '')
    } catch { /* network error — skip */ }
  }, [sinceTs])

  const refresh = useCallback(async () => {
    setLoading(true)
    await fetchLogs()
    setLoading(false)
  }, [fetchLogs])

  // Auto-scroll when following
  useEffect(() => {
    if (follow && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [logs, follow])

  // Polling — only when active and following
  useEffect(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }

    if (!active) return

    fetchLogs()
    if (follow) {
      pollRef.current = setInterval(fetchLogs, POLL_INTERVAL)
    }

    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [follow, active, fetchLogs])

  const scrollToBottom = useCallback(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [])

  const handleClear = useCallback(() => {
    const ts = new Date().toISOString()
    setLogs('')
    setSinceTs(ts)
    setSavedSince(ts)
  }, [])

  const handleShowAll = useCallback(() => {
    setSinceTs(null)
    setSavedSince(null)
  }, [])

  return (
    <div className="relative flex flex-col h-full rounded-lg border border-border overflow-hidden bg-[#0a0a0f]">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-bg-secondary border-b border-border">
        <div className="flex items-center gap-2">
          <span className="text-xs text-text-secondary font-mono">mission-control-dev</span>
          <span className={cn(
            'inline-block w-1.5 h-1.5 rounded-full',
            follow && active ? 'bg-accent-green animate-pulse' : 'bg-text-tertiary',
          )} />
        </div>
        <div className="flex items-center gap-1">
          {sinceTs && (
            <ToolbarButton
              icon={RotateCcw}
              label="Show all logs"
              onClick={handleShowAll}
            />
          )}
          <ToolbarButton
            icon={follow ? Pause : Play}
            label={follow ? 'Pause' : 'Follow'}
            onClick={() => setFollow((f) => !f)}
            active={follow}
          />
          <ToolbarButton
            icon={ArrowDownToLine}
            label="Scroll to bottom"
            onClick={scrollToBottom}
          />
          <ToolbarButton
            icon={RefreshCw}
            label="Refresh"
            onClick={refresh}
            spinning={loading}
          />
          <ToolbarButton
            icon={Trash2}
            label="Clear"
            onClick={handleClear}
          />
        </div>
      </div>

      {/* Log output */}
      <pre
        ref={containerRef}
        className="flex-1 min-h-0 overflow-auto p-3 text-xs font-mono text-text-primary leading-relaxed whitespace-pre-wrap break-all selection:bg-accent-cyan/20"
      >
        {logs || <span className="text-text-tertiary">No logs yet...</span>}
      </pre>
    </div>
  )
}

function ToolbarButton({
  icon: Icon,
  label,
  onClick,
  active,
  spinning,
}: {
  icon: typeof RefreshCw
  label: string
  onClick: () => void
  active?: boolean
  spinning?: boolean
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={cn(
        'p-1.5 rounded transition-colors',
        'text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary',
        active && 'text-accent-cyan',
      )}
    >
      <Icon className={cn('w-3.5 h-3.5', spinning && 'animate-spin')} />
    </button>
  )
}
