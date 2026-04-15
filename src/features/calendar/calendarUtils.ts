import type { WorkQueueJob } from '@/services/WorkQueueService'

/** Monday-start week anchor */
export function startOfWeek(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  d.setHours(0, 0, 0, 0)
  return d
}

export function endOfWeek(anchor: Date): Date {
  const d = new Date(anchor)
  d.setDate(d.getDate() + 6)
  d.setHours(23, 59, 59, 999)
  return d
}

export function getWeekDays(anchor: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(anchor)
    d.setDate(d.getDate() + i)
    return d
  })
}

export function getMonthGrid(year: number, month: number): Date[][] {
  const first = new Date(year, month, 1)
  const last = new Date(year, month + 1, 0)
  const startDay = first.getDay() === 0 ? 6 : first.getDay() - 1 // Mon=0
  const gridStart = new Date(first)
  gridStart.setDate(gridStart.getDate() - startDay)

  const weeks: Date[][] = []
  const cursor = new Date(gridStart)
  while (cursor <= last || weeks.length < 4 || cursor.getDay() !== 1) {
    if (cursor.getDay() === 1 || weeks.length === 0) weeks.push([])
    weeks[weeks.length - 1].push(new Date(cursor))
    cursor.setDate(cursor.getDate() + 1)
    if (weeks.length > 6) break
  }
  // Ensure each row has 7 days
  for (const week of weeks) {
    while (week.length < 7) {
      const last = week[week.length - 1]
      const next = new Date(last)
      next.setDate(next.getDate() + 1)
      week.push(next)
    }
  }
  return weeks
}

export function formatHour(hour: number): string {
  if (hour === 0) return '12 AM'
  if (hour < 12) return `${hour} AM`
  if (hour === 12) return '12 PM'
  return `${hour - 12} PM`
}

export type AgendaGroup = 'Today' | 'Tomorrow' | 'This Week' | 'Next Week' | 'Later'

export function getAgendaGroups(jobs: WorkQueueJob[]): Record<AgendaGroup, WorkQueueJob[]> {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const dayAfterTomorrow = new Date(tomorrow)
  dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 1)
  const thisWeekEnd = endOfWeek(startOfWeek(now))
  const nextWeekEnd = new Date(thisWeekEnd)
  nextWeekEnd.setDate(nextWeekEnd.getDate() + 7)

  const groups: Record<AgendaGroup, WorkQueueJob[]> = {
    'Today': [], 'Tomorrow': [], 'This Week': [], 'Next Week': [], 'Later': [],
  }

  for (const job of jobs) {
    const at = new Date(job.scheduled_at ?? job.next_run_at ?? job.created_at)
    if (at < dayAfterTomorrow && at >= today && at < tomorrow) groups['Today'].push(job)
    else if (at >= tomorrow && at < dayAfterTomorrow) groups['Tomorrow'].push(job)
    else if (at >= dayAfterTomorrow && at <= thisWeekEnd) groups['This Week'].push(job)
    else if (at > thisWeekEnd && at <= nextWeekEnd) groups['Next Week'].push(job)
    else if (at > nextWeekEnd) groups['Later'].push(job)
    else groups['Today'].push(job) // past jobs today
  }
  return groups
}

/** Get N consecutive days starting from anchor */
export function getNDays(anchor: Date, count: number): Date[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(anchor)
    d.setDate(d.getDate() + i)
    d.setHours(0, 0, 0, 0)
    return d
  })
}

/** End of a date range spanning N days from anchor */
export function endOfNDays(anchor: Date, count: number): Date {
  const d = new Date(anchor)
  d.setDate(d.getDate() + count - 1)
  d.setHours(23, 59, 59, 999)
  return d
}

/** Get a 14-day window around a date for the day-picker strip (-3 to +10) */
export function getDayPickerRange(anchor: Date): Date[] {
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(anchor)
    d.setDate(d.getDate() + (i - 3))
    d.setHours(0, 0, 0, 0)
    return d
  })
}

/** Default hour-row height (px). Views may compute a dynamic value to fit 12h
 *  in the available viewport — pass it to these helpers so positioning matches. */
const DEFAULT_HOUR_HEIGHT = 60

/** Top offset (px) for a job at a given start time, given the grid's hour-row height. */
export function jobTimeToPixels(scheduledAt: string, startHour: number, hourHeight: number = DEFAULT_HOUR_HEIGHT): number {
  const d = new Date(scheduledAt)
  const hours = d.getHours() + d.getMinutes() / 60
  return (hours - startHour) * hourHeight
}

/** Block height (px) for a duration, given the grid's hour-row height. Min 20px. */
export function jobDurationToHeight(durationMin: number, hourHeight: number = DEFAULT_HOUR_HEIGHT): number {
  return Math.max((durationMin / 60) * hourHeight, 20)
}

type JobColour = { border: string; bg: string; text: string; badge: string }

export function getJobColour(job: WorkQueueJob): JobColour {
  if (job.status === 'running') return { border: 'border-l-accent-amber', bg: 'bg-accent-amber/10', text: 'text-accent-amber', badge: 'amber' }
  if (job.status === 'completed') return { border: 'border-l-accent-green', bg: 'bg-accent-green/10', text: 'text-accent-green', badge: 'green' }
  if (job.status === 'failed') return { border: 'border-l-accent-red', bg: 'bg-accent-red/10', text: 'text-accent-red', badge: 'red' }
  if (job.status === 'paused') return { border: 'border-l-accent-amber', bg: 'bg-accent-amber/5', text: 'text-accent-amber', badge: 'amber' }
  if (job.status === 'cancelled') return { border: 'border-l-text-tertiary', bg: 'bg-bg-tertiary', text: 'text-text-tertiary', badge: 'default' }
  if (job.type === 'scan') return { border: 'border-l-accent-purple', bg: 'bg-accent-purple/10', text: 'text-accent-purple', badge: 'purple' }
  if (job.type === 'general') return { border: 'border-l-accent-blue', bg: 'bg-accent-blue/10', text: 'text-accent-blue', badge: 'blue' }
  if (job.type === 'system') return { border: 'border-l-accent-orange', bg: 'bg-accent-orange/10', text: 'text-accent-orange', badge: 'orange' }
  return { border: 'border-l-accent-cyan', bg: 'bg-accent-cyan/10', text: 'text-accent-cyan', badge: 'cyan' }
}

export function cronToHuman(cron: string): string {
  const parts = cron.trim().split(/\s+/)
  if (parts.length < 5) return cron
  const [min, hour, dom, , dow] = parts
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const timeStr = `${Number(hour) % 12 || 12}:${min.padStart(2, '0')} ${Number(hour) >= 12 ? 'PM' : 'AM'}`

  if (dom === '*' && dow === '*') return `Every day at ${timeStr}`
  if (dom === '*' && dow !== '*') {
    const dayIdx = Number(dow)
    return `Every ${dayNames[dayIdx] ?? dow} at ${timeStr}`
  }
  if (dom !== '*' && dow === '*') return `Monthly on day ${dom} at ${timeStr}`
  return `${cron} (${timeStr})`
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function isToday(d: Date): boolean {
  return isSameDay(d, new Date())
}

export function getJobTime(job: WorkQueueJob): Date {
  return new Date(job.scheduled_at ?? job.next_run_at ?? job.created_at)
}

/** Stable unique key for React rendering — uses occurrence_id when available */
export function getJobKey(job: WorkQueueJob): string {
  return job.occurrence_id || job.id
}

export function getModelShort(model: string | null): string {
  if (!model) return ''
  const m = model.toLowerCase()
  if (m.includes('opus')) return 'Opus'
  if (m.includes('sonnet')) return 'Sonnet'
  if (m.includes('haiku')) return 'Haiku'
  if (m.includes('gpt-4')) return 'GPT-4'
  if (m.includes('gpt-3')) return 'GPT-3.5'
  if (m.includes('gemini')) return 'Gemini'
  if (m.includes('minimax')) return 'MiniMax'
  if (m.includes('deepseek')) return 'DeepSeek'
  if (m.includes('qwen')) return 'Qwen'
  // Fallback: take the last segment after / and capitalize
  const parts = model.split('/')
  const name = parts[parts.length - 1]
  return name.length > 12 ? name.slice(0, 10) + '…' : name
}
