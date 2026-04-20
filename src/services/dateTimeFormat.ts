/**
 * Central date/time formatting for the app.
 * Uses en-AU so dates are DD/MM/YYYY and time is HH:MM:SS am/pm in the user's timezone.
 */

export type DateTimeInput = string | number | Date | null | undefined

/** Locale that gives DD/MM/YYYY and 12-hour time (Australia). */
const APP_LOCALE = 'en-AU'

// SQLite's datetime('now') produces 'YYYY-MM-DD HH:MM:SS' (space separator,
// no timezone suffix). JavaScript's Date parser treats that as LOCAL time —
// but our backend always stores UTC. Result: on AEST, a task that ran at
// 11:15 UTC shows as 11:15 local, visually a 10-hour offset. Gloworm 2.1
// calendar detail panel: "not showing the correct time things happened".
// Detect that specific format and force UTC by appending Z.
const SQLITE_DATETIME = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/

function normaliseInput(input: string | number): string | number {
  if (typeof input !== 'string') return input
  if (SQLITE_DATETIME.test(input)) {
    // Replace space separator with T and append Z so JS parses as UTC.
    return input.replace(' ', 'T') + 'Z'
  }
  return input
}

function toDate(input: DateTimeInput): Date | null {
  if (input == null) return null
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input
  const d = new Date(normaliseInput(input as string | number))
  return isNaN(d.getTime()) ? null : d
}

const dateOptions: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
}

const timeOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
}

const dateTimeOptions: Intl.DateTimeFormatOptions = {
  ...dateOptions,
  ...timeOptions,
}

/**
 * Format as date only: DD/MM/YYYY (user's timezone).
 */
export function formatDate(input: DateTimeInput): string {
  const d = toDate(input)
  return d ? d.toLocaleDateString(APP_LOCALE, dateOptions) : ''
}

/**
 * Format as time only: HH:MM:SS am/pm (user's timezone).
 */
export function formatTime(input: DateTimeInput): string {
  const d = toDate(input)
  return d ? d.toLocaleTimeString(APP_LOCALE, timeOptions) : ''
}

/**
 * Format as date and time: DD/MM/YYYY, HH:MM:SS am/pm (user's timezone).
 */
export function formatDateTime(input: DateTimeInput): string {
  const d = toDate(input)
  return d ? d.toLocaleString(APP_LOCALE, dateTimeOptions) : ''
}

const dateShortOptions: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
}

const timeShortOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
}

/**
 * Format as short date: "2 Apr" style (user's timezone).
 */
export function formatDateShort(input: DateTimeInput): string {
  const d = toDate(input)
  return d ? d.toLocaleDateString(APP_LOCALE, dateShortOptions) : ''
}

/**
 * Format as short time: HH:MM am/pm without seconds (user's timezone).
 */
export function formatTimeShort(input: DateTimeInput): string {
  const d = toDate(input)
  return d ? d.toLocaleTimeString(APP_LOCALE, timeShortOptions) : ''
}

/**
 * Format as "Today", "Yesterday", or fall back to formatDate().
 */
export function formatRelativeDate(input: DateTimeInput): string {
  const d = toDate(input)
  if (!d) return ''
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86_400_000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return formatDate(d)
}

/**
 * Format date/time with an explicit IANA timezone: "2024-01-15 14:30 EST".
 * Falls back to formatDateTime() if Intl formatting fails.
 */
export function formatDateTimeWithTimezone(
  input: DateTimeInput,
  timezone?: string,
): string {
  const d = toDate(input)
  if (!d) return ''
  try {
    const opts: Intl.DateTimeFormatOptions = {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short',
      ...(timezone ? { timeZone: timezone } : {}),
    }
    const parts = new Intl.DateTimeFormat('en-US', opts).formatToParts(d)
    const pick = (type: string) => parts.find(p => p.type === type)?.value
    const tz = [...parts].reverse().find(p => p.type === 'timeZoneName')?.value?.trim()
    return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}${tz ? ` ${tz}` : ''}`
  } catch {
    return formatDateTime(d)
  }
}

/**
 * Format as short date + time: "2 Apr, 02:30 pm" style.
 * Useful for applied-at timestamps and similar compact displays.
 */
export function formatDateTimeShort(input: DateTimeInput): string {
  const d = toDate(input)
  if (!d) return ''
  return d.toLocaleString(APP_LOCALE, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}
