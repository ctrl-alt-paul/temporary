import { describe, it, expect } from 'vitest'
import {
  buildCron,
  buildSummary,
  getNextRuns,
  configToPayload,
  payloadToConfig,
  tryParseFriendlyCron,
  type ScheduleConfig,
} from '../src/components/ui/schedule/scheduleUtils'

const base: ScheduleConfig = {
  intent: 'repeats',
  pattern: 'daily',
  time: '09:00',
  date: '',
  selectedDays: ['Mon', 'Wed', 'Fri'],
  monthDay: 1,
  cronExpr: '0 */6 * * *',
}

describe('buildCron', () => {
  it('returns null for non-repeats intent', () => {
    expect(buildCron({ ...base, intent: 'now' })).toBeNull()
    expect(buildCron({ ...base, intent: 'once' })).toBeNull()
  })

  it('builds daily cron', () => {
    expect(buildCron({ ...base, pattern: 'daily', time: '22:00' })).toBe('0 22 * * *')
    expect(buildCron({ ...base, pattern: 'daily', time: '06:30' })).toBe('30 6 * * *')
  })

  it('builds weekly cron with selected days', () => {
    expect(buildCron({ ...base, pattern: 'weekly', time: '09:00', selectedDays: ['Mon', 'Wed', 'Fri'] }))
      .toBe('0 9 * * 1,3,5')
  })

  it('builds weekly cron with single day', () => {
    expect(buildCron({ ...base, pattern: 'weekly', time: '14:30', selectedDays: ['Sun'] }))
      .toBe('30 14 * * 0')
  })

  it('returns null for weekly with no days', () => {
    expect(buildCron({ ...base, pattern: 'weekly', selectedDays: [] })).toBeNull()
  })

  it('builds monthly cron', () => {
    expect(buildCron({ ...base, pattern: 'monthly', time: '08:30', monthDay: 15 }))
      .toBe('30 8 15 * *')
  })

  it('clamps monthly day to 1-31', () => {
    expect(buildCron({ ...base, pattern: 'monthly', time: '08:00', monthDay: 0 }))
      .toBe('0 8 1 * *')
    expect(buildCron({ ...base, pattern: 'monthly', time: '08:00', monthDay: 99 }))
      .toBe('0 8 31 * *')
  })

  it('returns custom cron as-is', () => {
    expect(buildCron({ ...base, pattern: 'custom', cronExpr: '*/15 * * * *' }))
      .toBe('*/15 * * * *')
  })

  it('returns null for empty custom cron', () => {
    expect(buildCron({ ...base, pattern: 'custom', cronExpr: '  ' })).toBeNull()
  })
})

describe('buildSummary', () => {
  it('returns immediate message for now', () => {
    expect(buildSummary({ ...base, intent: 'now' })).toBe('Will run immediately')
  })

  it('returns once summary with date', () => {
    const s = buildSummary({ ...base, intent: 'once', date: '2026-04-15', time: '14:00' })
    expect(s).toContain('Runs once on')
    expect(s).toContain('2:00 PM')
  })

  it('returns daily summary', () => {
    expect(buildSummary({ ...base, pattern: 'daily', time: '06:00' }))
      .toBe('Runs daily at 6:00 AM')
  })

  it('returns weekly summary with multiple days', () => {
    const s = buildSummary({ ...base, pattern: 'weekly', selectedDays: ['Mon', 'Wed', 'Fri'], time: '09:00' })
    expect(s).toContain('Monday')
    expect(s).toContain('Wednesday')
    expect(s).toContain('Friday')
    expect(s).toContain('9:00 AM')
  })

  it('returns monthly summary', () => {
    const s = buildSummary({ ...base, pattern: 'monthly', monthDay: 1, time: '08:30' })
    expect(s).toBe('Runs on the 1st of each month at 8:30 AM')
  })

  it('returns custom summary for known pattern', () => {
    const s = buildSummary({ ...base, pattern: 'custom', cronExpr: '0 */6 * * *' })
    expect(s).toContain('every 6 hours')
  })
})

describe('getNextRuns', () => {
  it('returns empty for now intent', () => {
    expect(getNextRuns({ ...base, intent: 'now' })).toEqual([])
  })

  it('returns single run for once with future date', () => {
    const futureDate = new Date()
    futureDate.setFullYear(futureDate.getFullYear() + 1)
    const dateStr = futureDate.toISOString().split('T')[0]
    const runs = getNextRuns({ ...base, intent: 'once', date: dateStr, time: '14:00' })
    expect(runs).toHaveLength(1)
  })

  it('returns 4 daily runs by default', () => {
    const runs = getNextRuns({ ...base, pattern: 'daily', time: '09:00' })
    expect(runs).toHaveLength(4)
    // Each run should be 1 day apart
    for (let i = 1; i < runs.length; i++) {
      const diff = runs[i].getTime() - runs[i - 1].getTime()
      expect(diff).toBe(24 * 60 * 60 * 1000)
    }
  })

  it('returns weekly runs only on selected days', () => {
    const runs = getNextRuns({ ...base, pattern: 'weekly', selectedDays: ['Mon'], time: '09:00' })
    expect(runs).toHaveLength(4)
    for (const run of runs) {
      expect(run.getDay()).toBe(1) // Monday
    }
  })
})

describe('configToPayload', () => {
  it('maps now to immediate', () => {
    expect(configToPayload({ ...base, intent: 'now' })).toEqual({ schedule_type: 'immediate' })
  })

  it('maps once to scheduled_at', () => {
    const payload = configToPayload({ ...base, intent: 'once', date: '2026-04-15', time: '14:00' })
    expect(payload.schedule_type).toBe('once')
    expect(payload.scheduled_at).toBeDefined()
  })

  it('maps repeats to recurring with cron', () => {
    const payload = configToPayload({ ...base, intent: 'repeats', pattern: 'daily', time: '22:00' })
    expect(payload.schedule_type).toBe('recurring')
    expect(payload.cron_expression).toBe('0 22 * * *')
  })
})

describe('payloadToConfig', () => {
  it('reverse-maps immediate', () => {
    const config = payloadToConfig('immediate', null, null)
    expect(config.intent).toBe('now')
  })

  it('reverse-maps once', () => {
    const config = payloadToConfig('once', '2026-04-15T14:00:00.000Z', null)
    expect(config.intent).toBe('once')
    expect(config.date).toContain('2026')
  })

  it('reverse-maps recurring daily cron', () => {
    const config = payloadToConfig('recurring', null, '0 22 * * *')
    expect(config.intent).toBe('repeats')
    expect(config.pattern).toBe('daily')
    expect(config.time).toBe('22:00')
  })

  it('reverse-maps recurring weekly cron', () => {
    const config = payloadToConfig('recurring', null, '0 9 * * 1,3,5')
    expect(config.intent).toBe('repeats')
    expect(config.pattern).toBe('weekly')
    expect(config.selectedDays).toEqual(expect.arrayContaining(['Mon', 'Wed', 'Fri']))
  })

  it('reverse-maps recurring monthly cron', () => {
    const config = payloadToConfig('recurring', null, '30 8 15 * *')
    expect(config.intent).toBe('repeats')
    expect(config.pattern).toBe('monthly')
    expect(config.monthDay).toBe(15)
  })

  it('falls back to custom for complex cron', () => {
    const config = payloadToConfig('recurring', null, '*/15 * * * *')
    expect(config.intent).toBe('repeats')
    expect(config.pattern).toBe('custom')
  })
})

describe('tryParseFriendlyCron — extended patterns (07b fix)', () => {
  it('parses simple daily', () => {
    expect(tryParseFriendlyCron('0 9 * * *')).toMatchObject({ pattern: 'daily', time: '09:00' })
  })

  it('parses weekday list (weekdays)', () => {
    const r = tryParseFriendlyCron('30 14 * * 1-5')
    expect(r.pattern).toBe('weekly')
    expect(r.time).toBe('14:30')
    expect(r.selectedDays).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
  })

  it('parses weekend list (0,6)', () => {
    const r = tryParseFriendlyCron('0 0 * * 0,6')
    expect(r.pattern).toBe('weekly')
    expect(r.selectedDays).toEqual(['Sun', 'Sat'])
  })

  it('parses simple monthly day', () => {
    const r = tryParseFriendlyCron('0 9 15 * *')
    expect(r).toMatchObject({ pattern: 'monthly', time: '09:00', monthDay: 15 })
  })

  it('parses bare day-of-month range as monthly using first day', () => {
    // Without dow constraint, this is a "fires on days 1-7 monthly" pattern → monthly day 1
    const r = tryParseFriendlyCron('0 9 1-7 * *')
    expect(r).toMatchObject({ pattern: 'monthly', time: '09:00', monthDay: 1 })
  })

  it('falls back to custom when both DOM and DOW constrained (first-weekday-of-month idiom)', () => {
    // "0 9 1-7 * 1" relies on daemon's AND-semantic; not friendly-representable, stays as custom
    const r = tryParseFriendlyCron('0 9 1-7 * 1')
    expect(r.pattern).toBe('custom')
  })

  it('parses day list as monthly using first day', () => {
    const r = tryParseFriendlyCron('0 9 15,30 * *')
    expect(r).toMatchObject({ pattern: 'monthly', time: '09:00', monthDay: 15 })
  })

  it('falls back to custom for hour step expressions', () => {
    expect(tryParseFriendlyCron('0 */4 * * *').pattern).toBe('custom')
  })

  it('falls back to custom for minute step expressions', () => {
    expect(tryParseFriendlyCron('*/15 * * * *').pattern).toBe('custom')
  })

  it('falls back to custom for malformed input', () => {
    expect(tryParseFriendlyCron('garbage').pattern).toBe('custom')
    expect(tryParseFriendlyCron('0 0 0').pattern).toBe('custom')
  })
})
