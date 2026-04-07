/**
 * Tests for status-bar git indicator utilities and component rendering.
 */
import { describe, it, expect } from 'vitest'
import { shortenBranch } from '../src/features/status-bar/utils'

describe('shortenBranch', () => {
  it('returns last segment of a slashed branch name', () => {
    expect(shortenBranch('openclaw/feature/calendar-scheduler')).toBe('calendar-scheduler')
  })

  it('returns last segment for two-part names', () => {
    expect(shortenBranch('feature/my-branch')).toBe('my-branch')
  })

  it('returns the name unchanged when there are no slashes', () => {
    expect(shortenBranch('main')).toBe('main')
  })

  it('handles deeply nested branch names', () => {
    expect(shortenBranch('a/b/c/d/fix-thing')).toBe('fix-thing')
  })

  it('handles empty string', () => {
    expect(shortenBranch('')).toBe('')
  })
})
