/**
 * Gloworm 2.1 calendar panel regression: SQLite's datetime('now') output is
 * 'YYYY-MM-DD HH:MM:SS' with no timezone suffix. JS's Date constructor
 * parses that as LOCAL time, so a task that actually ran at 11:15 UTC on
 * an AEST client displayed as 11:15 AEST — 10 hours off. We normalise the
 * format to ISO-with-Z at parse time so every downstream formatter is
 * correct without needing a DB migration.
 */
import { describe, it, expect } from 'vitest'
import { formatTime, formatDateTime } from '../src/services/dateTimeFormat'

describe('dateTimeFormat — SQLite datetime format handling', () => {
  it('treats "2026-04-18 01:15:39" as UTC, not local', () => {
    // If parsed as local (buggy), an AEST client would see 01:15 am.
    // If parsed as UTC (fixed), an AEST client sees 11:15 am.
    const t = formatTime('2026-04-18 01:15:39')
    // Format is HH:MM:SS a.m./p.m. — extract the hour, must not be 01.
    // We don't pin the exact rendering because Intl output varies by
    // locale data, but the hour portion MUST reflect UTC→AEST offset.
    const parsed = new Date('2026-04-18T01:15:39Z')
    const expectedHour = parsed.toLocaleTimeString('en-AU', { hour: '2-digit', hour12: false }).slice(0, 2)
    expect(t.startsWith(expectedHour)).toBe(true)
  })

  it('also handles the T-separator form without Z (defensive)', () => {
    const a = formatDateTime('2026-04-18 01:15:39')
    const b = formatDateTime('2026-04-18T01:15:39')
    // Both strings should yield the same rendered value.
    expect(a).toBe(b)
  })

  it('fractional seconds on the naked form still UTC-interpreted', () => {
    const a = formatDateTime('2026-04-18 01:15:39.123')
    const b = formatDateTime('2026-04-18T01:15:39.123Z')
    expect(a).toBe(b)
  })

  it('leaves ISO-with-Z strings alone (already UTC)', () => {
    const a = formatDateTime('2026-04-18T01:15:00.000Z')
    const b = formatDateTime(new Date('2026-04-18T01:15:00.000Z'))
    expect(a).toBe(b)
  })
})
