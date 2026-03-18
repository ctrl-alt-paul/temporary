/**
 * Chat message queue: send vs enqueue decision and queue behaviour.
 */
import { describe, it, expect } from 'vitest'
import { getSendMode } from '@/pages/Chat'

describe('getSendMode', () => {
  it('returns "send" when not streaming and not pending', () => {
    expect(getSendMode(false, false)).toBe('send')
  })

  it('returns "enqueue" when streaming', () => {
    expect(getSendMode(true, false)).toBe('enqueue')
  })

  it('returns "enqueue" when mutation is pending', () => {
    expect(getSendMode(false, true)).toBe('enqueue')
  })

  it('returns "enqueue" when both streaming and pending', () => {
    expect(getSendMode(true, true)).toBe('enqueue')
  })
})
