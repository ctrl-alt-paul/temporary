/**
 * LastActivityLabel + ElapsedTimer — real-time timer components for task display.
 * @module components/project/LastActivityLabel
 */
import { useState, useEffect } from 'react'

/** Displays relative time since last activity, updating every second. */
export function LastActivityLabel({ activity }: { activity: { message: string; time: number } }) {
  const [ago, setAgo] = useState('')
  useEffect(() => {
    const update = () => {
      const s = Math.floor((Date.now() - activity.time) / 1000)
      setAgo(s < 5 ? 'just now' : s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago`)
    }
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [activity.time])
  const label = activity.message.replace(/^[🔧📋▶✅⚠️❌🚫⏹🔍🚀]+\s*/, '').slice(0, 35)
  return (
    <span className="text-[9px] text-text-quaternary truncate max-w-[200px]" title={activity.message}>
      Last: {label} — {ago}
    </span>
  )
}

/** Elapsed timer for in_progress tasks. Updates every second. */
export function ElapsedTimer({ startedAt }: { startedAt?: string }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!startedAt) return
    const start = new Date(startedAt).getTime()
    const MAX_ELAPSED = 86400 // 24h sanity cap
    const update = () => {
      const secs = Math.floor((Date.now() - start) / 1000)
      setElapsed(secs)
      if (secs >= MAX_ELAPSED) clearInterval(id)
    }
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [startedAt])
  if (!startedAt) return null
  const m = Math.floor(elapsed / 60)
  const s = elapsed % 60
  return <span className="text-[10px] font-mono text-accent-cyan/80 tabular-nums">⏱ {m}m {s.toString().padStart(2, '0')}s</span>
}
