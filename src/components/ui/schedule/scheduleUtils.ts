/**
 * Schedule utilities — cron builder, plain-English summary, next-runs calculator.
 * Used by the ScheduleDialog redesign to map intent-first UI to cron expressions.
 */

// ─── Types ──────────────────────────────────────────────────────────────────

export type ScheduleIntent = 'now' | 'once' | 'repeats'
export type RepeatPattern = 'daily' | 'weekly' | 'monthly' | 'custom'

export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'

export interface ScheduleConfig {
  intent: ScheduleIntent
  pattern: RepeatPattern
  time: string            // HH:MM
  date: string            // YYYY-MM-DD (for 'once')
  selectedDays: Weekday[] // for 'weekly'
  monthDay: number        // 1-31 for 'monthly'
  cronExpr: string        // raw cron for 'custom'
}

// ─── Constants ──────────────────────────────────────────────────────────────

export const WEEKDAYS: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const WEEKDAY_FULL: Record<Weekday, string> = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday',
  Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
}

/** Maps Weekday label to cron day-of-week number (Mon=1 .. Sun=0) */
const WEEKDAY_CRON: Record<Weekday, number> = {
  Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0,
}

export const CRON_PRESETS = [
  { label: 'Every weekday at 9am', cron: '0 9 * * 1-5' },
  { label: 'Every 6 hours', cron: '0 */6 * * *' },
  { label: 'Twice daily (9am & 5pm)', cron: '0 9,17 * * *' },
  { label: 'Every 15 minutes', cron: '*/15 * * * *' },
  { label: 'First Monday of month', cron: '0 9 1-7 * 1' },
] as const

// ─── Cron Builder ───────────────────────────────────────────────────────────

/** Build a cron expression from the friendly schedule config. */
export function buildCron(config: ScheduleConfig): string | null {
  const { intent, pattern, time, selectedDays, monthDay, cronExpr } = config
  if (intent !== 'repeats') return null

  const [hh, mm] = parseTime(time)

  switch (pattern) {
    case 'daily':
      return `${mm} ${hh} * * *`
    case 'weekly': {
      if (selectedDays.length === 0) return null
      const cronDays = selectedDays
        .map(d => WEEKDAY_CRON[d])
        .sort((a, b) => a - b)
        .join(',')
      return `${mm} ${hh} * * ${cronDays}`
    }
    case 'monthly': {
      const day = Math.max(1, Math.min(31, monthDay))
      return `${mm} ${hh} ${day} * *`
    }
    case 'custom':
      return cronExpr.trim() || null
    default:
      return null
  }
}

// ─── Summary Generator ─────────────────────────────────────────────────────

/** Generate a plain-English summary of the schedule. */
export function buildSummary(config: ScheduleConfig): string {
  const { intent, pattern, time, date, selectedDays, monthDay, cronExpr } = config

  if (intent === 'now') return 'Will run immediately'

  if (intent === 'once') {
    if (!date) return 'Pick a date and time'
    const formatted = formatDateFriendly(date)
    return `Runs once on ${formatted} at ${formatTime12(time)}`
  }

  // Repeats
  switch (pattern) {
    case 'daily':
      return `Runs daily at ${formatTime12(time)}`

    case 'weekly': {
      if (selectedDays.length === 0) return 'Select at least one day'
      if (selectedDays.length === 7) return `Runs every day at ${formatTime12(time)}`
      const sorted = WEEKDAYS.filter(d => selectedDays.includes(d))
      const names = sorted.map(d => WEEKDAY_FULL[d])
      const dayList = names.length <= 2
        ? names.join(' and ')
        : names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1]
      return `Runs every ${dayList} at ${formatTime12(time)}`
    }

    case 'monthly': {
      const day = Math.max(1, Math.min(31, monthDay))
      return `Runs on the ${ordinal(day)} of each month at ${formatTime12(time)}`
    }

    case 'custom': {
      if (!cronExpr.trim()) return 'Enter a cron expression'
      const parts = cronExpr.trim().split(/\s+/)
      if (parts.length !== 5) return 'Invalid cron expression'
      return describeCron(cronExpr.trim())
    }

    default:
      return ''
  }
}

// ─── Next Runs Calculator ───────────────────────────────────────────────────

/** Compute the next N run dates from the schedule config. */
export function getNextRuns(config: ScheduleConfig, count = 4): Date[] {
  const { intent, pattern, time, date, selectedDays, monthDay, cronExpr } = config
  const now = new Date()

  if (intent === 'now') return []

  if (intent === 'once') {
    if (!date || !time) return []
    const d = new Date(`${date}T${time}:00`)
    return d > now ? [d] : []
  }

  const [hh, mm] = parseTime(time)
  const runs: Date[] = []

  switch (pattern) {
    case 'daily': {
      const cursor = new Date(now)
      cursor.setHours(hh, mm, 0, 0)
      if (cursor <= now) cursor.setDate(cursor.getDate() + 1)
      while (runs.length < count) {
        runs.push(new Date(cursor))
        cursor.setDate(cursor.getDate() + 1)
      }
      break
    }

    case 'weekly': {
      if (selectedDays.length === 0) break
      const targetJsDays = new Set(selectedDays.map(d => WEEKDAY_CRON[d] === 0 ? 0 : WEEKDAY_CRON[d]))
      // Convert cron days to JS days (they happen to match for 1-6, 0=Sun)
      const cursor = new Date(now)
      cursor.setHours(hh, mm, 0, 0)
      if (cursor <= now) cursor.setDate(cursor.getDate() + 1)
      let safety = 0
      while (runs.length < count && safety < 60) {
        if (targetJsDays.has(cursor.getDay())) {
          runs.push(new Date(cursor))
        }
        cursor.setDate(cursor.getDate() + 1)
        safety++
      }
      break
    }

    case 'monthly': {
      const day = Math.max(1, Math.min(31, monthDay))
      const cursor = new Date(now.getFullYear(), now.getMonth(), day, hh, mm, 0)
      if (cursor <= now) cursor.setMonth(cursor.getMonth() + 1)
      while (runs.length < count) {
        // Clamp to actual days in month
        const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
        const actualDay = Math.min(day, daysInMonth)
        const run = new Date(cursor.getFullYear(), cursor.getMonth(), actualDay, hh, mm, 0)
        runs.push(run)
        cursor.setMonth(cursor.getMonth() + 1)
      }
      break
    }

    case 'custom': {
      // For custom cron, attempt a simple next-runs calculation
      const parsed = parseCronSimple(cronExpr.trim())
      if (!parsed) break
      const cursor = new Date(now)
      cursor.setSeconds(0, 0)
      cursor.setMinutes(cursor.getMinutes() + 1) // start from next minute
      let safety = 0
      while (runs.length < count && safety < 525_960) {
        // 525960 = minutes in a year
        if (cronMatches(parsed, cursor)) {
          runs.push(new Date(cursor))
        }
        cursor.setMinutes(cursor.getMinutes() + 1)
        safety++
        // Early exit after scanning 90 days
        if (safety > 129_600) break
      }
      break
    }
  }

  return runs
}

// ─── Internal Helpers ───────────────────────────────────────────────────────

function parseTime(time: string): [number, number] {
  const parts = time.split(':')
  return [parseInt(parts[0]) || 0, parseInt(parts[1]) || 0]
}

function formatTime12(time: string): string {
  const [hh, mm] = parseTime(time)
  const period = hh >= 12 ? 'PM' : 'AM'
  const h12 = hh === 0 ? 12 : hh > 12 ? hh - 12 : hh
  return `${h12}:${String(mm).padStart(2, '0')} ${period}`
}

function formatDateFriendly(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`)
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

export function formatNextRun(d: Date): string {
  const dayStr = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${dayStr} at ${timeStr}`
}

// ─── Simple Cron Describer ──────────────────────────────────────────────────

function describeCron(cron: string): string {
  const parts = cron.split(/\s+/)
  if (parts.length !== 5) return `Custom: ${cron}`

  const [min, hour, dom, month, dow] = parts

  // Common patterns
  if (min.startsWith('*/') && hour === '*' && dom === '*' && month === '*' && dow === '*') {
    return `Runs every ${min.slice(2)} minutes`
  }
  if (hour.startsWith('*/') && min === '0' && dom === '*' && month === '*' && dow === '*') {
    return `Runs every ${hour.slice(2)} hours`
  }
  if (dom === '*' && month === '*' && dow === '*') {
    return `Runs daily at ${formatCronTime(hour, min)}`
  }
  if (dom === '*' && month === '*' && dow === '1-5') {
    return `Runs every weekday at ${formatCronTime(hour, min)}`
  }
  if (dom === '*' && month === '*' && dow !== '*') {
    const days = describeDow(dow)
    return `Runs every ${days} at ${formatCronTime(hour, min)}`
  }
  if (dom !== '*' && month === '*' && dow === '*') {
    return `Runs on day ${dom} of each month at ${formatCronTime(hour, min)}`
  }

  return `Custom schedule: ${cron}`
}

function formatCronTime(hour: string, min: string): string {
  if (hour.includes(',')) {
    return hour.split(',').map(h => formatTime12(`${h}:${min === '0' ? '00' : min}`)).join(' and ')
  }
  const hh = parseInt(hour)
  if (isNaN(hh)) return `${hour}:${min}`
  return formatTime12(`${hh}:${min === '0' ? '00' : min}`)
}

function describeDow(dow: string): string {
  const dayNames: Record<string, string> = {
    '0': 'Sunday', '1': 'Monday', '2': 'Tuesday', '3': 'Wednesday',
    '4': 'Thursday', '5': 'Friday', '6': 'Saturday', '7': 'Sunday',
  }
  if (dow.includes(',')) {
    const days = dow.split(',').map(d => dayNames[d] ?? d)
    if (days.length <= 2) return days.join(' and ')
    return days.slice(0, -1).join(', ') + ', and ' + days[days.length - 1]
  }
  if (dow.includes('-')) {
    const [start, end] = dow.split('-')
    return `${dayNames[start] ?? start} through ${dayNames[end] ?? end}`
  }
  return dayNames[dow] ?? dow
}

// ─── Simple Cron Parser (for next-runs) ─────────────────────────────────────

interface ParsedCron {
  minutes: Set<number>
  hours: Set<number>
  daysOfMonth: Set<number> | null // null = all
  months: Set<number> | null
  daysOfWeek: Set<number> | null
}

function parseCronSimple(cron: string): ParsedCron | null {
  const parts = cron.split(/\s+/)
  if (parts.length !== 5) return null

  try {
    return {
      minutes: parseCronField(parts[0], 0, 59),
      hours: parseCronField(parts[1], 0, 23),
      daysOfMonth: parts[2] === '*' ? null : parseCronField(parts[2], 1, 31),
      months: parts[3] === '*' ? null : parseCronField(parts[3], 1, 12),
      daysOfWeek: parts[4] === '*' ? null : parseCronField(parts[4], 0, 7),
    }
  } catch {
    return null
  }
}

function parseCronField(field: string, min: number, max: number): Set<number> {
  const values = new Set<number>()
  for (const part of field.split(',')) {
    if (part.includes('/')) {
      const [range, stepStr] = part.split('/')
      const step = parseInt(stepStr)
      const start = range === '*' ? min : parseInt(range)
      for (let i = start; i <= max; i += step) values.add(i)
    } else if (part.includes('-')) {
      const [startStr, endStr] = part.split('-')
      const start = parseInt(startStr)
      const end = parseInt(endStr)
      for (let i = start; i <= end; i++) values.add(i)
    } else if (part === '*') {
      for (let i = min; i <= max; i++) values.add(i)
    } else {
      const v = parseInt(part)
      if (!isNaN(v)) values.add(v)
    }
  }
  return values
}

function cronMatches(parsed: ParsedCron, d: Date): boolean {
  if (!parsed.minutes.has(d.getMinutes())) return false
  if (!parsed.hours.has(d.getHours())) return false
  if (parsed.months && !parsed.months.has(d.getMonth() + 1)) return false

  const domMatch = !parsed.daysOfMonth || parsed.daysOfMonth.has(d.getDate())
  const dow = d.getDay()
  const dowMatch = !parsed.daysOfWeek || parsed.daysOfWeek.has(dow) || (dow === 0 && parsed.daysOfWeek.has(7))

  // If both dom and dow are specified, cron uses OR logic
  if (parsed.daysOfMonth && parsed.daysOfWeek) {
    return domMatch || dowMatch
  }
  return domMatch && dowMatch
}

// ─── Config ↔ Backend Mapping ───────────────────────────────────────────────

/** Map ScheduleConfig to the backend schedule_type + fields. */
export function configToPayload(config: ScheduleConfig): {
  schedule_type: 'immediate' | 'once' | 'recurring'
  scheduled_at?: string
  cron_expression?: string
} {
  if (config.intent === 'now') {
    return { schedule_type: 'immediate' }
  }

  if (config.intent === 'once') {
    return {
      schedule_type: 'once',
      scheduled_at: config.date && config.time
        ? new Date(`${config.date}T${config.time}:00`).toISOString()
        : undefined,
    }
  }

  // Repeats
  const cron = buildCron(config)
  return {
    schedule_type: 'recurring',
    cron_expression: cron ?? undefined,
  }
}

/** Reverse-map a backend job's schedule fields to a ScheduleConfig for editing. */
export function payloadToConfig(
  scheduleType: 'immediate' | 'once' | 'recurring',
  scheduledAt: string | null,
  cronExpression: string | null,
): ScheduleConfig {
  const defaults: ScheduleConfig = {
    intent: 'now',
    pattern: 'daily',
    time: '22:00',
    date: '',
    selectedDays: ['Mon', 'Wed', 'Fri'],
    monthDay: 1,
    cronExpr: cronExpression ?? '0 22 * * *',
  }

  if (scheduleType === 'immediate') {
    return { ...defaults, intent: 'now' }
  }

  if (scheduleType === 'once' && scheduledAt) {
    const d = new Date(scheduledAt)
    const pad = (n: number) => String(n).padStart(2, '0')
    return {
      ...defaults,
      intent: 'once',
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    }
  }

  if (scheduleType === 'recurring' && cronExpression) {
    const parsed = tryParseFriendlyCron(cronExpression)
    return {
      ...defaults,
      intent: 'repeats',
      ...parsed,
      cronExpr: cronExpression,
    }
  }

  return defaults
}

/**
 * Attempt to reverse-parse a cron expression into friendly pattern + fields.
 * Handles common patterns produced by the friendly UI plus a number of
 * "complex but still recognisable" forms users might write by hand:
 *   - day-of-month ranges (`0 9 1-7 * 1` → first Monday of month, mapped to monthly+monthDay=1)
 *   - day lists (`0 9 15,30 * *` → multi-day monthly, mapped to monthly+monthDay=first)
 *   - weekday lists (`30 2 * * 1-5` → weekdays, weekly+selectedDays)
 *   - hour/minute steps (`0 *​/4 * * *` → falls back to custom; not friendly-representable)
 *
 * For unmappable expressions we return `pattern: 'custom'` so the UI shows the
 * raw cron and lets the user edit it directly.
 */
export function tryParseFriendlyCron(cron: string): Partial<ScheduleConfig> {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) return { pattern: 'custom' }

  const [min, hour, dom, month, dow] = parts

  // Step expressions in min/hour can't be represented by friendly UI (which is
  // single-time-per-day). Surface as custom.
  if (min.includes('/') || hour.includes('/')) {
    return { pattern: 'custom' }
  }

  const hh = parseInt(hour, 10)
  const mm = parseInt(min, 10)
  if (isNaN(hh) || isNaN(mm)) return { pattern: 'custom' }

  const time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`

  // Daily: M H * * *
  if (dom === '*' && month === '*' && dow === '*') {
    return { pattern: 'daily', time }
  }

  // Weekly: M H * * <days>  — accepts ranges (1-5) and lists (0,6) via parseDowToWeekdays
  if (dom === '*' && month === '*' && dow !== '*') {
    const days = parseDowToWeekdays(dow)
    if (days.length > 0) return { pattern: 'weekly', time, selectedDays: days }
  }

  // Monthly: M H <day(s)> * *  — accepts ranges (1-7) and lists (15,30).
  // We collapse to monthly+single-day using the first day in the expression
  // (best-effort friendly representation; full range/list isn't UI-expressible).
  if (month === '*' && dow === '*') {
    const firstDay = parseFirstDomNumber(dom)
    if (firstDay != null && firstDay >= 1 && firstDay <= 31) {
      return { pattern: 'monthly', time, monthDay: firstDay }
    }
  }

  return { pattern: 'custom', time }
}

/**
 * Extract the first day-of-month number from a cron DOM field that may contain
 * ranges (`1-7`), lists (`15,30`), or a single value. Returns null if none parse.
 */
function parseFirstDomNumber(field: string): number | null {
  // Take the first comma-separated token, then the first range start (if any)
  const firstToken = field.split(',')[0]
  const firstNum = firstToken.split('-')[0]
  const n = parseInt(firstNum, 10)
  return isNaN(n) ? null : n
}

function parseDowToWeekdays(dow: string): Weekday[] {
  const cronToWeekday: Record<number, Weekday> = {
    0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun',
  }
  const result: Weekday[] = []
  for (const part of dow.split(',')) {
    if (part.includes('-')) {
      const [start, end] = part.split('-').map(Number)
      for (let i = start; i <= end; i++) {
        const w = cronToWeekday[i]
        if (w && !result.includes(w)) result.push(w)
      }
    } else {
      const w = cronToWeekday[parseInt(part)]
      if (w && !result.includes(w)) result.push(w)
    }
  }
  return result
}
