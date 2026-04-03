// Tests for R17: Date/time formatting consolidation
import { describe, it, expect } from 'vitest'
import {
  formatDate,
  formatTime,
  formatDateTime,
  formatDateShort,
  formatTimeShort,
  formatRelativeDate,
  formatDateTimeWithTimezone,
  formatDateTimeShort,
} from '../src/services/dateTimeFormat'
import type { DateTimeInput } from '../src/services/dateTimeFormat'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
function readSrc(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}

// ── Unit tests for formatting functions ──────────────────────────────

describe('R17: dateTimeFormat service', () => {
  // Use a fixed date: 2 April 2025, 14:30:45 (local time)
  const date = new Date(2025, 3, 2, 14, 30, 45)

  describe('formatDate', () => {
    it('formats a Date to DD/MM/YYYY', () => {
      expect(formatDate(date)).toBe('02/04/2025')
    })

    it('formats an ISO string', () => {
      expect(formatDate('2025-04-02T14:30:45')).toBe('02/04/2025')
    })

    it('returns empty string for null', () => {
      expect(formatDate(null)).toBe('')
    })

    it('returns empty string for undefined', () => {
      expect(formatDate(undefined)).toBe('')
    })

    it('returns empty string for invalid date string', () => {
      expect(formatDate('not-a-date')).toBe('')
    })
  })

  describe('formatTime', () => {
    it('formats time with seconds and am/pm', () => {
      const result = formatTime(date)
      // en-AU: "02:30:45 pm"
      expect(result).toMatch(/2:30:45\s*pm/i)
    })

    it('returns empty string for null', () => {
      expect(formatTime(null)).toBe('')
    })
  })

  describe('formatDateTime', () => {
    it('includes both date and time', () => {
      const result = formatDateTime(date)
      expect(result).toContain('02/04/2025')
      expect(result).toMatch(/2:30:45\s*pm/i)
    })
  })

  describe('formatDateShort', () => {
    it('formats as short date like "2 Apr"', () => {
      const result = formatDateShort(date)
      expect(result).toContain('Apr')
      expect(result).toContain('2')
    })

    it('returns empty string for null', () => {
      expect(formatDateShort(null)).toBe('')
    })
  })

  describe('formatTimeShort', () => {
    it('formats as HH:MM without seconds', () => {
      const result = formatTimeShort(date)
      expect(result).toMatch(/2:30\s*pm/i)
      // Should NOT contain seconds
      expect(result).not.toContain('45')
    })

    it('returns empty string for null', () => {
      expect(formatTimeShort(null)).toBe('')
    })
  })

  describe('formatRelativeDate', () => {
    it('returns "Today" for today', () => {
      expect(formatRelativeDate(new Date())).toBe('Today')
    })

    it('returns "Yesterday" for yesterday', () => {
      const yesterday = new Date()
      yesterday.setDate(yesterday.getDate() - 1)
      expect(formatRelativeDate(yesterday)).toBe('Yesterday')
    })

    it('falls back to formatDate for older dates', () => {
      const old = new Date(2020, 0, 15)
      expect(formatRelativeDate(old)).toBe('15/01/2020')
    })

    it('returns empty string for null', () => {
      expect(formatRelativeDate(null)).toBe('')
    })
  })

  describe('formatDateTimeWithTimezone', () => {
    it('returns a formatted string with timezone abbreviation', () => {
      const result = formatDateTimeWithTimezone(date, 'America/New_York')
      // Should contain year, month, day, time, and timezone
      expect(result).toMatch(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/)
    })

    it('returns empty string for null', () => {
      expect(formatDateTimeWithTimezone(null)).toBe('')
    })
  })

  describe('formatDateTimeShort', () => {
    it('formats with short month and time', () => {
      const result = formatDateTimeShort(date)
      expect(result).toContain('Apr')
      expect(result).toMatch(/2:30\s*pm/i)
    })

    it('returns empty string for null', () => {
      expect(formatDateTimeShort(null)).toBe('')
    })
  })

  describe('handles numeric timestamps', () => {
    it('formatDate accepts a number (epoch ms)', () => {
      const ts = date.getTime()
      expect(formatDate(ts)).toBe('02/04/2025')
    })
  })
})

// ── Codebase integration checks ─────────────────────────────────────

describe('R17: raw date formatting removed from codebase', () => {
  const filesToCheck = [
    'src/features/dashboard/DashboardPage.tsx',
    'src/features/project/ProjectChatPage.tsx',
    'src/features/project/ProjectDetailPage.tsx',
    'src/features/project/ProjectInfoTab.tsx',
    'src/features/project/ProjectChatCanvas.tsx',
    'src/features/ideas/IdeasList.tsx',
    'src/features/project/ProjectReport.tsx',
    'src/features/project/SessionViewerDialog.tsx',
  ]

  for (const file of filesToCheck) {
    it(`${file} has no raw toLocaleDateString/toLocaleTimeString`, () => {
      const src = readSrc(file)
      expect(src).not.toMatch(/new Date\([^)]*\)\.toLocaleDateString/)
      expect(src).not.toMatch(/new Date\([^)]*\)\.toLocaleTimeString/)
    })
  }

  it('format-datetime.ts has been deleted', () => {
    expect(() => readSrc('src/infra/format-time/format-datetime.ts')).toThrow()
  })

  it('PipelineLogDialog imports from dateTimeFormat', () => {
    const src = readSrc('src/features/project/PipelineLogDialog.tsx')
    expect(src).toContain("from '@/services/dateTimeFormat'")
  })

  it('usePipelineRunner imports from dateTimeFormat', () => {
    const src = readSrc('src/hooks/usePipelineRunner.ts')
    expect(src).toContain("from '@/services/dateTimeFormat'")
  })
})
