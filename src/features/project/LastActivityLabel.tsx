/**
 * LastActivityLabel + ElapsedTimer — real-time timer components for task display.
 * ElapsedTimer delegates to the shared useElapsedTime hook for consistent formatting
 * (drops zero-seconds, rolls to hours, handles null start).
 * @module components/project/LastActivityLabel
 */
import { useState, useEffect } from 'react'
import { useElapsedTime } from '@/hooks/useElapsedTime'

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

/** Elapsed timer for in_progress tasks. Delegates to useElapsedTime. */
export function ElapsedTimer({ startedAt }: { startedAt?: string }) {
  const elapsed = useElapsedTime(startedAt ?? null, true)
  if (!elapsed) return null
  return <span className="text-[10px] font-mono text-accent-cyan/80 tabular-nums">⏱ {elapsed}</span>
}
