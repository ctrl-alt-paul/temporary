/**
 * Chat message queue: send vs enqueue decision and effective model resolution.
 */
import { describe, it, expect } from 'vitest'
import { getSendMode, getEffectiveModel } from '@/pages/Chat'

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

describe('getEffectiveModel', () => {
  it('returns session model when set', () => {
    expect(getEffectiveModel('minimax/M1', 'agent-default', 'first-id')).toBe('minimax/M1')
  })

  it('returns agent default when session model is empty', () => {
    expect(getEffectiveModel('', 'agent-default', 'first-id')).toBe('agent-default')
    expect(getEffectiveModel(null, 'agent-default', 'first-id')).toBe('agent-default')
  })

  it('returns first model id when session and agent default are empty', () => {
    expect(getEffectiveModel('', '', 'first-id')).toBe('first-id')
    expect(getEffectiveModel(null, null, 'first-id')).toBe('first-id')
  })

  it('returns empty string when all inputs empty', () => {
    expect(getEffectiveModel('', '', '')).toBe('')
    expect(getEffectiveModel(null, null, undefined)).toBe('')
  })

  it('trims whitespace from session and agent model', () => {
    expect(getEffectiveModel('  session-model  ', null, '')).toBe('session-model')
    expect(getEffectiveModel('', '  agent-default  ', '')).toBe('agent-default')
  })
})
