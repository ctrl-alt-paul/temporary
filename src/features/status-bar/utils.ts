/**
 * Shared formatters and threshold helpers for StatusBar and Credits page.
 */

/** Countdown string: "2d 5h", "12h 34m", "Resetting now", "No reset" */
export function formatCountdown(resetsAt: string | null): string {
  if (!resetsAt) return 'No reset'
  const diff = new Date(resetsAt).getTime() - Date.now()
  if (diff <= 0) return 'Resetting now'
  const h = Math.floor(diff / 3_600_000)
  const m = Math.floor((diff % 3_600_000) / 60_000)
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`
  return `${h}h ${m}m`
}

/** Compact countdown for chips: "2h14m", "3d", "now" */
export function fmtReset(resetsAt: string | null): string {
  if (!resetsAt) return ''
  const diff = new Date(resetsAt).getTime() - Date.now()
  if (diff <= 0) return 'now'
  const h = Math.floor(diff / 3_600_000)
  const m = Math.floor((diff % 3_600_000) / 60_000)
  if (h >= 24) return `${Math.floor(h / 24)}d`
  return `${h}h${String(m).padStart(2, '0')}m`
}

/** Full reset date in AEST: "5 Jan, 3:00 pm AEST" */
export function fmtResetFull(resetsAt: string | null): string {
  if (!resetsAt) return ''
  const s = new Date(resetsAt).toLocaleString('en-AU', {
    timeZone: 'Australia/Brisbane',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
  return s !== 'Invalid Date' ? s + ' AEST' : ''
}

/** Short date: "Jan 5" */
export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-AU', {
    timeZone: 'Australia/Brisbane',
    month: 'short',
    day: 'numeric',
  })
}

/** Full reset date in AEST (same as Credits page formatResetDate) */
export function formatResetDate(resetsAt: string | null): string {
  if (!resetsAt) return 'No reset date'
  return new Date(resetsAt).toLocaleString('en-AU', {
    timeZone: 'Australia/Brisbane',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }) + ' AEST'
}

/**
 * Shorten a git branch name for compact display.
 * "openclaw/feature/calendar-scheduler" → "calendar-scheduler"
 * "main" → "main"
 */
export function shortenBranch(branch: string): string {
  const parts = branch.split('/')
  return parts[parts.length - 1]
}

/** Text colour class based on utilization threshold */
export function thresholdTone(pct: number): string {
  if (pct >= 80) return 'text-accent-red'
  if (pct >= 60) return 'text-accent-yellow'
  return 'text-accent-green'
}

/** Gradient class for progress bars based on utilization */
export function thresholdBar(pct: number): string {
  if (pct >= 95) return 'from-accent-red to-accent-red'
  if (pct >= 80) return 'from-accent-amber to-accent-red'
  if (pct >= 60) return 'from-accent-yellow to-accent-amber'
  return 'from-accent-green to-accent-cyan'
}

/** Progress bar with gradient and glow */
export function progressRailClasses(value: number, tone: string) {
  return {
    value: Math.max(0, Math.min(100, value)),
    tone,
  }
}
