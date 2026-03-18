/**
 * Central date/time formatting for the app.
 * Uses en-AU so dates are DD/MM/YYYY and time is HH:MM:SS am/pm in the user's timezone.
 */

export type DateTimeInput = string | number | Date | null | undefined

/** Locale that gives DD/MM/YYYY and 12-hour time (Australia). */
const APP_LOCALE = 'en-AU'

function toDate(input: DateTimeInput): Date | null {
  if (input == null) return null
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input
  const d = new Date(input as string | number)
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
