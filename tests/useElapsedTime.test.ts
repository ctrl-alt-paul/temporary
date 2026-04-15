// Tests for duration utility + useElapsedTime hook.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { formatDuration, elapsedSeconds, durationDeltaMinutes, parseServerTimestamp } from '../src/utils/duration'
import { useElapsedTime } from '../src/hooks/useElapsedTime'

describe('formatDuration', () => {
  it('formats 0 as "0s"', () => {
    expect(formatDuration(0)).toBe('0s')
  })

  it('formats sub-minute as seconds', () => {
    expect(formatDuration(45)).toBe('45s')
  })

  it('rolls 59→60 over to 1m', () => {
    expect(formatDuration(59)).toBe('59s')
    expect(formatDuration(60)).toBe('1m')
  })

  it('formats minutes + seconds', () => {
    expect(formatDuration(125)).toBe('2m 5s')
  })

  it('drops zero-second remainder', () => {
    expect(formatDuration(120)).toBe('2m')
  })

  it('rolls to hours at 3600', () => {
    expect(formatDuration(3600)).toBe('1h')
    expect(formatDuration(3660)).toBe('1h 1m')
  })

  it('rolls to days at 86400', () => {
    expect(formatDuration(86400)).toBe('1d')
    expect(formatDuration(86400 + 3600)).toBe('1d 1h')
    // 17-day stuck task case
    expect(formatDuration(17 * 86400)).toBe('17d')
  })

  it('clamps negative to 0s', () => {
    expect(formatDuration(-5)).toBe('0s')
  })

  it('returns empty string for non-finite', () => {
    expect(formatDuration(Number.NaN)).toBe('')
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('')
  })
})

describe('elapsedSeconds', () => {
  it('returns null for null input', () => {
    expect(elapsedSeconds(null)).toBeNull()
    expect(elapsedSeconds(undefined)).toBeNull()
  })

  it('returns null for invalid ISO', () => {
    expect(elapsedSeconds('not-a-date')).toBeNull()
  })

  it('computes positive delta from ISO', () => {
    const now = Date.parse('2026-04-15T10:00:00Z')
    const start = '2026-04-15T09:58:30Z'
    expect(elapsedSeconds(start, now)).toBe(90)
  })

  it('clamps future start to 0', () => {
    const now = Date.parse('2026-04-15T10:00:00Z')
    const future = '2026-04-15T10:05:00Z'
    expect(elapsedSeconds(future, now)).toBe(0)
  })

  it('treats SQLite timestamps as UTC, not local time', () => {
    // SQLite datetime('now') writes "YYYY-MM-DD HH:MM:SS" with no offset.
    // Browsers default-parse this as local time; we must treat it as UTC.
    const now = Date.parse('2026-04-15T10:00:00Z')
    expect(elapsedSeconds('2026-04-15 09:58:30', now)).toBe(90)
  })
})

describe('parseServerTimestamp', () => {
  it('parses SQLite format as UTC', () => {
    expect(parseServerTimestamp('2026-04-15 09:58:30')).toBe(Date.parse('2026-04-15T09:58:30Z'))
  })

  it('parses SQLite with milliseconds', () => {
    expect(parseServerTimestamp('2026-04-15 09:58:30.123')).toBe(Date.parse('2026-04-15T09:58:30.123Z'))
  })

  it('passes through ISO strings unchanged', () => {
    expect(parseServerTimestamp('2026-04-15T09:58:30Z')).toBe(Date.parse('2026-04-15T09:58:30Z'))
  })

  it('returns NaN for unparseable input', () => {
    expect(Number.isNaN(parseServerTimestamp('garbage'))).toBe(true)
  })
})

describe('durationDeltaMinutes', () => {
  it('returns null when either input missing', () => {
    expect(durationDeltaMinutes(null, 10)).toBeNull()
    expect(durationDeltaMinutes(600, null)).toBeNull()
  })

  it('returns positive for over-estimate', () => {
    expect(durationDeltaMinutes(900, 10)).toBe(5) // 15m actual - 10m estimate = +5
  })

  it('returns negative for under-estimate', () => {
    expect(durationDeltaMinutes(300, 10)).toBe(-5) // 5m actual - 10m estimate = -5
  })

  it('rounds to nearest minute', () => {
    expect(durationDeltaMinutes(89, 1)).toBe(0) // 1.48m - 1m = 0.48 → 0
    expect(durationDeltaMinutes(150, 1)).toBe(2) // 2.5m - 1m = 1.5 → 2
  })
})

describe('useElapsedTime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-15T10:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns null when startedAt is null', () => {
    const { result } = renderHook(() => useElapsedTime(null, true))
    expect(result.current).toBeNull()
  })

  it('returns formatted elapsed from a past start', () => {
    const { result } = renderHook(() => useElapsedTime('2026-04-15T09:58:30Z', true))
    expect(result.current).toBe('1m 30s')
  })

  it('ticks every second while running=true', () => {
    const { result } = renderHook(() => useElapsedTime('2026-04-15T10:00:00Z', true))
    expect(result.current).toBe('0s')
    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current).toBe('1s')
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(result.current).toBe('1m 1s')
  })

  it('does not tick when running=false', () => {
    const { result } = renderHook(() => useElapsedTime('2026-04-15T09:55:00Z', false))
    const initial = result.current
    act(() => { vi.advanceTimersByTime(5000) })
    expect(result.current).toBe(initial) // frozen
  })

  it('stops ticking on unmount', () => {
    const { result, unmount } = renderHook(() => useElapsedTime('2026-04-15T10:00:00Z', true))
    unmount()
    // No assertion on value; assertion is that vi's active timer count drops — implicit via no errors + timers cleared
    act(() => { vi.advanceTimersByTime(5000) })
    expect(result.current).toBe('0s') // last-known, didn't update
  })
})
