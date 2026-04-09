/**
 * Source-reading tests for the Phase 4.4 AI review panel.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function read(rel: string) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

// ─── Service layer ─────────────────────────────────────────────────────────

describe('OsDefinitionService — AI review', () => {
  const src = read('src/services/OsDefinitionService.ts')

  it('exports reviewDefinition and createAiDraft', () => {
    expect(src).toContain('export function reviewDefinition(')
    expect(src).toContain('export function createAiDraft(')
  })

  it('exports the typed shapes', () => {
    for (const t of [
      'AiReviewMode', 'AiReviewSource', 'AiRecommendationKind',
      'AiRecommendation', 'AiReviewResult', 'AiReviewInput', 'AiDraftInput',
    ]) {
      const re = new RegExp(`export (interface|type) ${t}\\b`)
      expect(src).toMatch(re)
    }
  })

  it('hits /ai-review and /ai-draft via POST', () => {
    expect(src).toContain("/ai-review`, {")
    expect(src).toContain("/ai-draft`, {")
  })
})

// ─── AiReviewPanel ─────────────────────────────────────────────────────────

describe('AiReviewPanel', () => {
  const src = read('src/features/playbooks/components/AiReviewPanel.tsx')

  it('uses ModelSelector for the model picker', () => {
    expect(src).toContain('ModelSelector')
    expect(src).toContain('value={model}')
  })

  it('exposes mode and scope selects', () => {
    expect(src).toContain('MODE_OPTIONS')
    expect(src).toContain('SCOPE_OPTIONS')
    expect(src).toContain("value: 'critique'")
    expect(src).toContain("value: 'tighten'")
    expect(src).toContain("value: 'recent'")
  })

  it('uses react-query mutations for review and draft creation', () => {
    expect(src).toContain('useMutation')
    expect(src).toContain('reviewDefinition(detail.definition.id')
    expect(src).toContain('createAiDraft(detail.definition.id')
  })

  it('displays recommendations with per-item accept checkbox', () => {
    expect(src).toContain('recommendations.map')
    expect(src).toContain('accepted')
    expect(src).toContain('toggleAccepted')
    expect(src).toContain('aria-label={`Accept ${rec.title}`}')
  })

  it('renders an empty state when no recommendations are returned', () => {
    expect(src).toContain('No suggestions')
    expect(src).toContain('AI review unavailable')
  })

  it('Apply button is disabled when no recommendations are accepted', () => {
    expect(src).toContain('disabled={acceptedCount === 0 || draftMutation.isPending}')
  })

  it('Apply button calls createAiDraft with the accepted recommendation ids', () => {
    expect(src).toContain('applied_recommendation_ids: Array.from(accepted)')
  })

  it('does NOT publish directly — only creates a draft', () => {
    expect(src).not.toContain('publishDraftVersion')
    expect(src).not.toContain('publishVersion(')
  })

  it('flags stub vs llm source on the result envelope', () => {
    expect(src).toContain("result?.source === 'stub'")
    expect(src).toContain("result?.source === 'llm'")
  })
})

// ─── OverviewTab AI review wiring ──────────────────────────────────────────

describe('OverviewTab AI review wiring', () => {
  const src = read('src/features/playbooks/tabs/OverviewTab.tsx')

  it('imports AiReviewPanel and renders an AI Review button', () => {
    expect(src).toContain('AiReviewPanel')
    expect(src).toContain('overview-ai-review-button')
    expect(src).toContain('AI Review')
  })

  it('disables AI Review for archived definitions and definitions without a published version', () => {
    expect(src).toContain('disabled={archived || !current_version}')
  })

  it('AI review and edit panels are mutually exclusive', () => {
    expect(src).toContain('reviewing ? (')
    expect(src).toContain('editing ?')
  })

  it('opens the editor automatically after a draft is created from the review', () => {
    expect(src).toContain('onDraftCreated={() => { setReviewing(false); setEditing(true) }}')
  })
})

// ─── files ─────────────────────────────────────────────────────────────────

describe('files', () => {
  it('AiReviewPanel exists', () => {
    expect(existsSync(join(ROOT, 'src/features/playbooks/components/AiReviewPanel.tsx'))).toBe(true)
  })
})
