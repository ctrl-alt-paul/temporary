/**
 * Slice 05.6 — unit tests for the routing helpers that drive the
 * Proposals UI components. Tests the pure-function routing logic
 * extracted into ProposalService so the components themselves stay
 * thin. Full component-rendering tests for the chip row / merge
 * compare view are deferred; the branching logic here is the
 * bug-prone part.
 *
 * Covers:
 *   - pickEvidenceRenderer dispatches by source
 *   - parseSimilarity tolerates null / malformed JSON
 *   - pickMergeBadgeMatch threshold + status-open check
 */
import { describe, it, expect } from 'vitest'
import {
  pickEvidenceRenderer,
  parseSimilarity,
  pickMergeBadgeMatch,
} from '../src/services/ProposalService'

describe('pickEvidenceRenderer', () => {
  it('routes dex_project_review → review', () => {
    expect(pickEvidenceRenderer('dex_project_review')).toBe('review')
  })
  it('routes dex_ps_audit → audit', () => {
    expect(pickEvidenceRenderer('dex_ps_audit')).toBe('audit')
  })
  it('routes open_scan → generic', () => {
    expect(pickEvidenceRenderer('open_scan')).toBe('generic')
  })
  it('routes unknown sources → generic', () => {
    expect(pickEvidenceRenderer('something_new')).toBe('generic')
    expect(pickEvidenceRenderer(null)).toBe('generic')
    expect(pickEvidenceRenderer(undefined)).toBe('generic')
  })
})

describe('parseSimilarity', () => {
  it('returns [] for null', () => {
    expect(parseSimilarity(null)).toEqual([])
  })
  it('returns [] for malformed JSON', () => {
    expect(parseSimilarity('not json')).toEqual([])
  })
  it('returns [] when JSON is not an array', () => {
    expect(parseSimilarity('{"foo":"bar"}')).toEqual([])
  })
  it('parses a well-formed array', () => {
    const json = JSON.stringify([{ id: 'a', title: 'T', score: 0.8 }])
    expect(parseSimilarity(json)).toEqual([{ id: 'a', title: 'T', score: 0.8 }])
  })
})

describe('pickMergeBadgeMatch', () => {
  const statusByIdFn = (map: Record<string, string>) =>
    (id: string) => map[id]

  it('returns null when similar_to_json is empty', () => {
    expect(pickMergeBadgeMatch(null, () => 'pending')).toBeNull()
  })

  it('filters out matches below 0.5 threshold', () => {
    const json = JSON.stringify([
      { id: 'low', title: 'Low match', score: 0.3 },
    ])
    expect(pickMergeBadgeMatch(json, () => 'pending')).toBeNull()
  })

  it('returns null when top match is merged / rejected / shelved', () => {
    const json = JSON.stringify([
      { id: 'gone', title: 'Already merged', score: 0.9 },
    ])
    expect(pickMergeBadgeMatch(json, () => 'merged')).toBeNull()
    expect(pickMergeBadgeMatch(json, () => 'rejected')).toBeNull()
    expect(pickMergeBadgeMatch(json, () => 'shelved')).toBeNull()
  })

  it('returns the first open match above threshold', () => {
    const json = JSON.stringify([
      { id: 'gone', title: 'Merged one', score: 0.95 },
      { id: 'live', title: 'Open one', score: 0.72 },
    ])
    const status = statusByIdFn({ gone: 'merged', live: 'pending' })
    const match = pickMergeBadgeMatch(json, status)
    expect(match?.id).toBe('live')
    expect(match?.score).toBe(0.72)
  })

  it('accepts approved proposals as open matches', () => {
    const json = JSON.stringify([
      { id: 'appr', title: 'Approved dup', score: 0.6 },
    ])
    const match = pickMergeBadgeMatch(json, () => 'approved')
    expect(match?.id).toBe('appr')
  })
})
