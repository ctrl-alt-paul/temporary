/**
 * Tests for generateId() fallback behaviour.
 * Verifies UUID generation works in both secure (crypto.randomUUID available)
 * and non-secure (plain HTTP LAN, crypto.randomUUID unavailable) contexts.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Replicate generateId exactly as it appears in the source files
function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe('generateId', () => {
  describe('secure context (crypto.randomUUID available)', () => {
    it('returns a valid v4 UUID', () => {
      const id = generateId()
      expect(id).toMatch(UUID_REGEX)
    })

    it('returns unique values on each call', () => {
      const ids = new Set(Array.from({ length: 100 }, () => generateId()))
      expect(ids.size).toBe(100)
    })
  })

  describe('non-secure context (crypto.randomUUID unavailable — plain HTTP LAN)', () => {
    let originalRandomUUID: (() => `${string}-${string}-${string}-${string}-${string}`) | undefined

    beforeEach(() => {
      originalRandomUUID = crypto.randomUUID
      // Simulate non-secure context by removing randomUUID
      Object.defineProperty(crypto, 'randomUUID', {
        value: undefined,
        configurable: true,
        writable: true,
      })
    })

    afterEach(() => {
      Object.defineProperty(crypto, 'randomUUID', {
        value: originalRandomUUID,
        configurable: true,
        writable: true,
      })
    })

    it('falls back to Math.random implementation', () => {
      const id = generateId()
      expect(typeof id).toBe('string')
      expect(id.length).toBe(36)
    })

    it('fallback produces correct UUID format (8-4-4-4-12)', () => {
      const id = generateId()
      const parts = id.split('-')
      expect(parts.length).toBe(5)
      expect(parts[0].length).toBe(8)
      expect(parts[1].length).toBe(4)
      expect(parts[2].length).toBe(4)
      expect(parts[3].length).toBe(4)
      expect(parts[4].length).toBe(12)
    })

    it('fallback version nibble is always 4', () => {
      for (let i = 0; i < 50; i++) {
        const id = generateId()
        expect(id[14]).toBe('4')
      }
    })

    it('fallback variant bits are correct (8, 9, a, or b)', () => {
      for (let i = 0; i < 50; i++) {
        const id = generateId()
        expect(['8', '9', 'a', 'b']).toContain(id[19])
      }
    })

    it('fallback returns unique values on each call', () => {
      const ids = new Set(Array.from({ length: 100 }, () => generateId()))
      expect(ids.size).toBe(100)
    })


  })

  describe('no crypto at all (extreme edge case)', () => {
    it('still returns a string without throwing', () => {
      // Simulate by calling the fallback branch directly
      const fallback = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
      })
      const id = fallback()
      expect(typeof id).toBe('string')
      expect(id.length).toBe(36)
    })
  })
})
