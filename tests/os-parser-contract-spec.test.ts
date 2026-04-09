/**
 * Validator unit tests for the parser_contract spec format.
 * Companion to os-validation-check-spec.test.ts.
 */
import { describe, it, expect } from 'vitest'
import {
  parseContractSpec,
  validateContractSpec,
} from '../server/services/osParserContractSpec.js'

const VALID_SAMPLE = {
  contract_key: 'TEST_MARKER',
  title: 'Test marker',
  marker_format: '<!--TEST-->',
  pattern: '<!--TEST-->',
  schema: { foo: 'bar' },
  failure_protocol: { retry: false },
  side_effects: { writes: 'nothing' },
  parsed_by: 'tests',
}

// ─── tolerant mode ─────────────────────────────────────────────────────────

describe('parseContractSpec — tolerant mode', () => {
  it('returns null for null/empty body', () => {
    expect(parseContractSpec(null)).toBeNull()
    expect(parseContractSpec('')).toBeNull()
  })

  it('returns null for unparseable JSON', () => {
    expect(parseContractSpec('{not json')).toBeNull()
  })

  it('returns null when JSON parses to a non-object', () => {
    expect(parseContractSpec('[1,2,3]')).toBeNull()
    expect(parseContractSpec('"string"')).toBeNull()
  })

  it('returns the parsed spec for a valid payload', () => {
    const spec = parseContractSpec(JSON.stringify(VALID_SAMPLE))
    expect(spec).not.toBeNull()
    expect(spec!.contract_key).toBe('TEST_MARKER')
  })

  it('still throws on bad shape even in tolerant mode', () => {
    expect(() => parseContractSpec(JSON.stringify({ contract_key: '' })))
      .toThrow(/contract_key is required/)
  })
})

// ─── strict mode ───────────────────────────────────────────────────────────

describe('parseContractSpec — strict mode', () => {
  it('throws on null/empty body', () => {
    expect(() => parseContractSpec(null, { strict: true }))
      .toThrow(/content_body is required/)
    expect(() => parseContractSpec('', { strict: true }))
      .toThrow(/content_body is required/)
  })

  it('throws on unparseable JSON', () => {
    expect(() => parseContractSpec('{not json', { strict: true }))
      .toThrow(/not valid JSON/)
  })

  it('throws when JSON parses to a non-object', () => {
    expect(() => parseContractSpec('[1,2,3]', { strict: true }))
      .toThrow(/must be an object/)
  })

  it('still accepts valid payloads', () => {
    const spec = parseContractSpec(JSON.stringify(VALID_SAMPLE), { strict: true })
    expect(spec!.contract_key).toBe('TEST_MARKER')
  })
})

// ─── shape validation ─────────────────────────────────────────────────────

describe('validateContractSpec — shape rules', () => {
  function clone(overrides: Record<string, unknown> = {}) {
    return { ...VALID_SAMPLE, ...overrides }
  }

  it('rejects missing contract_key', () => {
    expect(() => validateContractSpec(clone({ contract_key: '' })))
      .toThrow(/contract_key is required/)
    expect(() => validateContractSpec(clone({ contract_key: '   ' })))
      .toThrow(/contract_key is required/)
    const { contract_key: _ck, ...withoutKey } = VALID_SAMPLE
    expect(() => validateContractSpec(withoutKey as any))
      .toThrow(/contract_key is required/)
  })

  it('rejects non-string title', () => {
    expect(() => validateContractSpec(clone({ title: 42 })))
      .toThrow(/title must be a string/)
  })

  it('rejects spec with neither marker_format nor pattern', () => {
    expect(() => validateContractSpec(clone({ marker_format: undefined, pattern: undefined })))
      .toThrow(/must include marker_format and\/or pattern/)
    expect(() => validateContractSpec(clone({ marker_format: '', pattern: '' })))
      .toThrow(/must include marker_format and\/or pattern/)
  })

  it('accepts spec with only marker_format', () => {
    expect(() => validateContractSpec(clone({ pattern: undefined }))).not.toThrow()
  })

  it('accepts spec with only pattern', () => {
    expect(() => validateContractSpec(clone({ marker_format: undefined }))).not.toThrow()
  })

  it('rejects non-string marker_format', () => {
    expect(() => validateContractSpec(clone({ marker_format: 42 })))
      .toThrow(/marker_format must be a string/)
  })

  it('rejects non-string pattern', () => {
    expect(() => validateContractSpec(clone({ pattern: 42 })))
      .toThrow(/pattern must be a string/)
  })

  it('rejects malformed regex pattern (typoed brackets)', () => {
    expect(() => validateContractSpec(clone({ pattern: '[unclosed' })))
      .toThrow(/not a valid regex/)
  })

  it('accepts a valid complex regex pattern', () => {
    expect(() => validateContractSpec(clone({
      pattern: '<!--TASK_PLAN([\\s\\S]*?)TASK_PLAN-->',
    }))).not.toThrow()
  })

  it('accepts schema as object OR array', () => {
    expect(() => validateContractSpec(clone({ schema: { foo: 'bar' } }))).not.toThrow()
    expect(() => validateContractSpec(clone({ schema: [{ title: 'x' }] }))).not.toThrow()
  })

  it('rejects non-object schema', () => {
    expect(() => validateContractSpec(clone({ schema: 'string' })))
      .toThrow(/schema must be an object or array/)
  })

  it('rejects non-object failure_protocol', () => {
    expect(() => validateContractSpec(clone({ failure_protocol: 'string' })))
      .toThrow(/failure_protocol must be an object/)
    expect(() => validateContractSpec(clone({ failure_protocol: [1, 2] })))
      .toThrow(/failure_protocol must be an object/)
  })

  it('rejects non-object side_effects', () => {
    expect(() => validateContractSpec(clone({ side_effects: 'string' })))
      .toThrow(/side_effects must be an object/)
  })

  it('rejects non-string parsed_by', () => {
    expect(() => validateContractSpec(clone({ parsed_by: 42 })))
      .toThrow(/parsed_by must be a string/)
  })

  it('rejects non-string owner_domain', () => {
    expect(() => validateContractSpec(clone({ owner_domain: 42 })))
      .toThrow(/owner_domain must be a string/)
  })

  it('rejects null spec', () => {
    expect(() => validateContractSpec(null as any))
      .toThrow(/must be an object/)
  })

  it('rejects array spec', () => {
    expect(() => validateContractSpec([] as any))
      .toThrow(/must be an object/)
  })
})
