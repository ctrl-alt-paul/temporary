/**
 * Sanity check: Vitest and setup run correctly.
 */
import { describe, it, expect } from 'vitest'

describe('test setup', () => {
  it('runs with jsdom and globals', () => {
    expect(typeof window).toBe('object')
    expect(1 + 1).toBe(2)
  })
})
