/**
 * Quiet-hours util — shared evaluator between dispatcher + telegramSender.
 * Gloworm bug 17: Telegram bypassed quiet hours because the check lived
 * only in the dispatcher; direct sender calls skipped it.
 */
import { describe, it, expect } from 'vitest'
import { isInQuietHours } from '../server/services/notifications/quietHoursUtil.js'

function at(hhmm: string): Date {
  // Build a Date that Brisbane timezone reads back as the given HH:MM. Pick a
  // safe UTC hour offset (Brisbane is UTC+10 year-round — no DST).
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date()
  d.setUTCHours((h - 10 + 24) % 24, m, 0, 0)
  return d
}

describe('isInQuietHours', () => {
  it('returns false for null/undefined config', () => {
    expect(isInQuietHours(null)).toBe(false)
    expect(isInQuietHours(undefined)).toBe(false)
  })

  it('returns false when start/end missing', () => {
    expect(isInQuietHours({ start: '22:00' } as any)).toBe(false)
    expect(isInQuietHours({ end: '07:00' } as any)).toBe(false)
  })

  it('handles a same-day window (09:00 → 17:00)', () => {
    const qh = { start: '09:00', end: '17:00', tz: 'Australia/Brisbane' }
    expect(isInQuietHours(qh, at('08:30'))).toBe(false)
    expect(isInQuietHours(qh, at('12:30'))).toBe(true)
    expect(isInQuietHours(qh, at('17:00'))).toBe(false)
  })

  it('handles an overnight window (22:00 → 07:00) — wraps midnight', () => {
    const qh = { start: '22:00', end: '07:00', tz: 'Australia/Brisbane' }
    expect(isInQuietHours(qh, at('21:59'))).toBe(false)
    expect(isInQuietHours(qh, at('22:00'))).toBe(true)
    expect(isInQuietHours(qh, at('02:00'))).toBe(true)
    expect(isInQuietHours(qh, at('06:59'))).toBe(true)
    expect(isInQuietHours(qh, at('07:00'))).toBe(false)
    expect(isInQuietHours(qh, at('14:00'))).toBe(false)
  })
})
