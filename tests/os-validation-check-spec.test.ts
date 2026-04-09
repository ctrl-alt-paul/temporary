/**
 * Validator unit tests — Phase 3 fix C.
 * Direct coverage of parseCheckSpec / validateCheckSpec without touching DB.
 */
import { describe, it, expect } from 'vitest'
import {
  parseCheckSpec,
  validateCheckSpec,
} from '../server/services/osValidationCheckSpec.js'

const KINDS = ['artifact_present', 'artifact_excerpt_matches', 'cost_below']

// ─── tolerant mode (executor path) ─────────────────────────────────────────

describe('parseCheckSpec — tolerant mode', () => {
  it('returns null for null/empty body', () => {
    expect(parseCheckSpec(null, { validKinds: KINDS })).toBeNull()
    expect(parseCheckSpec('', { validKinds: KINDS })).toBeNull()
  })

  it('returns null for unparseable JSON (so executor can fall through to adapter)', () => {
    expect(parseCheckSpec('{not json', { validKinds: KINDS })).toBeNull()
  })

  it('returns null when JSON parses but has no `checks` key', () => {
    expect(parseCheckSpec('{"source_file":"x.js"}', { validKinds: KINDS })).toBeNull()
  })

  it('returns null when JSON parses to a non-object (array, primitive)', () => {
    expect(parseCheckSpec('[1,2,3]', { validKinds: KINDS })).toBeNull()
    expect(parseCheckSpec('"string"', { validKinds: KINDS })).toBeNull()
    expect(parseCheckSpec('42', { validKinds: KINDS })).toBeNull()
  })

  it('returns the parsed spec for a valid checks payload', () => {
    const body = JSON.stringify({
      version: 1,
      checks: [
        { id: 'has_files', kind: 'artifact_present', params: { artifact_type: 'file_manifest' } },
      ],
    })
    const spec = parseCheckSpec(body, { validKinds: KINDS })
    expect(spec).not.toBeNull()
    expect(spec!.checks.length).toBe(1)
  })
})

// ─── strict mode (publish path) ───────────────────────────────────────────

describe('parseCheckSpec — strict mode', () => {
  it('throws on unparseable JSON (instead of returning null)', () => {
    expect(() => parseCheckSpec('{not json', { validKinds: KINDS, strict: true }))
      .toThrow(/check spec is not valid JSON/)
  })

  it('still allows metadata-only content (no `checks` key)', () => {
    expect(parseCheckSpec('{"source_file":"x.js"}', { validKinds: KINDS, strict: true }))
      .toBeNull()
  })

  it('still allows null/empty body', () => {
    expect(parseCheckSpec(null, { validKinds: KINDS, strict: true })).toBeNull()
    expect(parseCheckSpec('', { validKinds: KINDS, strict: true })).toBeNull()
  })
})

// ─── shape validation (both modes) ─────────────────────────────────────────

describe('validateCheckSpec — shape rules', () => {
  function spec(checks: any[], extra: any = {}) {
    return { version: 1, checks, ...extra }
  }

  it('rejects non-object specs', () => {
    expect(() => validateCheckSpec(null, KINDS)).toThrow(/must be an object/)
    expect(() => validateCheckSpec([], KINDS)).toThrow(/must be an object/)
  })

  it('rejects non-array `checks`', () => {
    expect(() => validateCheckSpec({ checks: 'wrong' } as any, KINDS))
      .toThrow(/checks must be an array/)
  })

  it('rejects unsupported version', () => {
    expect(() => validateCheckSpec(spec([], { version: 99 }), KINDS))
      .toThrow(/unsupported check spec version: 99/)
  })

  it('accepts missing version (treated as default)', () => {
    expect(() => validateCheckSpec({ checks: [] }, KINDS)).not.toThrow()
  })

  it('rejects checks missing id', () => {
    expect(() => validateCheckSpec(spec([{ kind: 'artifact_present' }]), KINDS))
      .toThrow(/check\[0\]\.id is required/)
  })

  it('rejects empty/whitespace id', () => {
    expect(() => validateCheckSpec(spec([{ id: '   ', kind: 'artifact_present' }]), KINDS))
      .toThrow(/check\[0\]\.id is required/)
  })

  it('rejects unknown kind', () => {
    expect(() => validateCheckSpec(
      spec([{ id: 'x', kind: 'made_up_kind' }]),
      KINDS,
    )).toThrow(/check\[0\]\.kind must be one of/)
  })

  it('rejects kind with whitespace typo', () => {
    expect(() => validateCheckSpec(
      spec([{ id: 'x', kind: 'artifact_present ' }]),
      KINDS,
    )).toThrow(/check\[0\]\.kind must be one of/)
  })

  it('rejects non-object params', () => {
    expect(() => validateCheckSpec(
      spec([{ id: 'x', kind: 'artifact_present', params: 'wrong' as any }]),
      KINDS,
    )).toThrow(/check\[0\]\.params must be an object/)
  })

  it('rejects array params', () => {
    expect(() => validateCheckSpec(
      spec([{ id: 'x', kind: 'artifact_present', params: ['nope'] as any }]),
      KINDS,
    )).toThrow(/check\[0\]\.params must be an object/)
  })

  it('allows missing params (uses defaults)', () => {
    expect(() => validateCheckSpec(spec([{ id: 'x', kind: 'artifact_present' }]), KINDS))
      .not.toThrow()
  })

  it('rejects bad classification_on_fail', () => {
    expect(() => validateCheckSpec(
      spec([{ id: 'x', kind: 'artifact_present', classification_on_fail: 'bug' }]),
      KINDS,
    )).toThrow(/classification_on_fail must be one of/)
  })

  it('accepts every legal classification', () => {
    for (const c of [
      'execution_issue', 'playbook_gap', 'validation_gap', 'prompt_gap', 'infra_issue',
    ]) {
      expect(() => validateCheckSpec(
        spec([{ id: 'x', kind: 'artifact_present', classification_on_fail: c }]),
        KINDS,
      )).not.toThrow()
    }
  })

  it('reports the failing index when checks[2] is bad', () => {
    expect(() => validateCheckSpec(
      spec([
        { id: 'a', kind: 'artifact_present' },
        { id: 'b', kind: 'cost_below' },
        { id: 'c', kind: 'mystery' },
      ]),
      KINDS,
    )).toThrow(/check\[2\]\.kind/)
  })
})

// ─── opts.validKinds requirement ───────────────────────────────────────────

describe('parseCheckSpec — opts safety', () => {
  it('throws when validKinds is missing', () => {
    expect(() => parseCheckSpec('{}', {} as any)).toThrow(/validKinds/)
  })

  it('throws when validKinds is not an array', () => {
    expect(() => parseCheckSpec('{}', { validKinds: 'all' as any })).toThrow(/validKinds/)
  })
})
