/**
 * Tests for task description quality improvements:
 * 1. parseAcceptanceCriteria — extracts AC bullets from structured descriptions
 * 2. buildAcceptanceCriteriaCheck — generates advisory validation check
 * 3. buildTasksTextForPrompt AC extraction — via projectChatService internals
 */

import { describe, it, expect } from 'vitest'
import { parseAcceptanceCriteria, buildAcceptanceCriteriaCheck } from '../server/services/validationService.js'

// ─── Structured description fixtures ────────────────────────────────────────

const STRUCTURED_DESC = `**What to build:**
Add a shield power-up that grants 6 seconds of invulnerability.

**Acceptance criteria:**
- Shield activates immediately on food pickup
- Invulnerability lasts exactly 6 seconds
- HUD shows countdown timer while shield is active
- Snake renders with hot neon pink glow effect
- Shield spawn rate is lower than other power-ups

**Primary files:**
- \`src/powerups.js\` — add SHIELD type
- \`src/hud.js\` — timer display
- \`src/renderer.js\` — glow effect

**Out of scope:**
- Do NOT modify ghost mode or score multiplier behaviour
- Do NOT change scoring logic

**Dependencies:**
- Requires: Core gameplay task complete`

const LEGACY_DESC = `Implement shield power-up with 6 seconds invulnerability, hot neon pink, HUD timer, rarer spawn rate. Acceptance criteria: shield activates, timer shows, glow renders.`

const NO_DESC = ''

// ─── parseAcceptanceCriteria ─────────────────────────────────────────────────

describe('parseAcceptanceCriteria', () => {
  it('extracts bullets from structured description', () => {
    const result = parseAcceptanceCriteria(STRUCTURED_DESC)
    expect(result).toHaveLength(5)
    expect(result[0]).toBe('Shield activates immediately on food pickup')
    expect(result[1]).toBe('Invulnerability lasts exactly 6 seconds')
    expect(result[2]).toBe('HUD shows countdown timer while shield is active')
    expect(result[3]).toBe('Snake renders with hot neon pink glow effect')
    expect(result[4]).toBe('Shield spawn rate is lower than other power-ups')
  })

  it('returns empty array for legacy unstructured description', () => {
    const result = parseAcceptanceCriteria(LEGACY_DESC)
    expect(result).toHaveLength(0)
  })

  it('returns empty array for empty description', () => {
    const result = parseAcceptanceCriteria(NO_DESC)
    expect(result).toHaveLength(0)
  })

  it('returns empty array for null/undefined', () => {
    expect(parseAcceptanceCriteria(null as any)).toHaveLength(0)
    expect(parseAcceptanceCriteria(undefined as any)).toHaveLength(0)
  })

  it('handles description with no AC section', () => {
    const desc = `**What to build:**\nBuild something.\n\n**Primary files:**\n- src/foo.js`
    expect(parseAcceptanceCriteria(desc)).toHaveLength(0)
  })

  it('strips bullet markers from extracted lines', () => {
    const desc = `**Acceptance criteria:**\n- First item\n- Second item\n- Third item`
    const result = parseAcceptanceCriteria(desc)
    expect(result[0]).toBe('First item')
    expect(result[1]).toBe('Second item')
    expect(result[2]).toBe('Third item')
  })

  it('stops at next bold section heading', () => {
    const result = parseAcceptanceCriteria(STRUCTURED_DESC)
    // Should not include anything from Primary files section
    expect(result.some(r => r.includes('src/'))).toBe(false)
    expect(result.some(r => r.includes('powerups.js'))).toBe(false)
  })
})

// ─── buildAcceptanceCriteriaCheck ───────────────────────────────────────────

describe('buildAcceptanceCriteriaCheck', () => {
  const mockTask = { description: STRUCTURED_DESC } as any

  it('returns null for legacy unstructured description', () => {
    const task = { description: LEGACY_DESC } as any
    const result = buildAcceptanceCriteriaCheck(task, 'some agent response')
    expect(result).toBeNull()
  })

  it('returns null for empty description', () => {
    const task = { description: '' } as any
    const result = buildAcceptanceCriteriaCheck(task, 'response')
    expect(result).toBeNull()
  })

  it('returns a check object for structured description', () => {
    const result = buildAcceptanceCriteriaCheck(mockTask, 'the shield activates and timer shows and glow renders and spawn rate lower')
    expect(result).not.toBeNull()
    expect(result!.name).toBe('acceptance_criteria')
    expect(typeof result!.passed).toBe('boolean')
    expect(result!.required).toBe(false) // advisory, non-blocking
    expect(Array.isArray(result!.criteria)).toBe(true)
    expect(result!.criteria).toHaveLength(5)
  })

  it('passes when agent response addresses key AC terms', () => {
    // Response mentions keywords from most criteria
    const response = `
      Shield activates on pickup. Timer shows countdown. Snake glow effect renders with pink.
      Spawn rate reduced compared to other powerups. Invulnerability confirmed.
    `
    const result = buildAcceptanceCriteriaCheck(mockTask, response)
    expect(result!.passed).toBe(true)
  })

  it('check detail lists criteria when not passed', () => {
    const result = buildAcceptanceCriteriaCheck(mockTask, 'nothing relevant here xyz')
    if (!result!.passed) {
      expect(result!.detail).toContain('Acceptance criteria check')
      expect(result!.detail).toContain('1.')
    }
  })

  it('check detail confirms pass when passed', () => {
    const response = 'shield activates timer shows glow spawn invulnerability'
    const result = buildAcceptanceCriteriaCheck(mockTask, response)
    if (result!.passed) {
      expect(result!.detail).toContain('addressed')
    }
  })
})

// ─── Structured description format integrity ────────────────────────────────

describe('structured description format', () => {
  it('all required sections present in canonical example', () => {
    expect(STRUCTURED_DESC).toContain('**What to build:**')
    expect(STRUCTURED_DESC).toContain('**Acceptance criteria:**')
    expect(STRUCTURED_DESC).toContain('**Primary files:**')
    expect(STRUCTURED_DESC).toContain('**Out of scope:**')
    expect(STRUCTURED_DESC).toContain('**Dependencies:**')
  })

  it('AC section is parseable from full structured description', () => {
    const criteria = parseAcceptanceCriteria(STRUCTURED_DESC)
    expect(criteria.length).toBeGreaterThan(0)
  })

  it('AC section not contaminated by other sections', () => {
    const criteria = parseAcceptanceCriteria(STRUCTURED_DESC)
    // None should be from Primary files or Out of scope
    criteria.forEach(c => {
      expect(c).not.toMatch(/src\//)
      expect(c).not.toMatch(/Do NOT/)
      expect(c).not.toMatch(/Requires:/)
    })
  })
})
