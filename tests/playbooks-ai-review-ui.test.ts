/**
 * Source-reading tests for the Phase 4.4 hardened AI review panel.
 * Phase 4.4 first cut shipped sync mutations; the hardening pass switched
 * to streaming + a real second-call apply, so the assertions are updated
 * accordingly.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function read(rel: string) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

// ─── Service layer ─────────────────────────────────────────────────────────

describe('OsDefinitionService — AI review (streaming + real apply)', () => {
  const src = read('src/services/OsDefinitionService.ts')

  it('exports both sync + streaming review/apply functions', () => {
    for (const fn of [
      'reviewDefinition',
      'createAiDraft',
      'applyAiRecommendations',
      'streamAiReview',
      'streamAiApply',
    ]) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('exports the typed shapes including raw_text + apply input/result', () => {
    for (const t of [
      'AiReviewMode', 'AiReviewSource', 'AiRecommendationKind',
      'AiRecommendation', 'AiReviewResult', 'AiReviewInput', 'AiDraftInput',
      'AiApplyInput', 'AiApplyResult', 'StreamHandlers',
    ]) {
      const re = new RegExp(`export (interface|type) ${t}\\b`)
      expect(src).toMatch(re)
    }
  })

  it('AiReviewResult includes raw_text and evidence_summary fields', () => {
    expect(src).toMatch(/raw_text: string \| null/)
    expect(src).toMatch(/evidence_summary:/)
  })

  it('hits both sync and streaming AI endpoints', () => {
    expect(src).toContain('/ai-review`, {')
    expect(src).toContain('/ai-draft`, {')
    expect(src).toContain('/ai-apply`, {')
    expect(src).toContain('ai-review-stream')
    expect(src).toContain('ai-apply-stream')
  })

  it('has an SSE consumer that parses event: chunk / done / error', () => {
    expect(src).toContain('text/event-stream')
    expect(src).toContain("currentEvent === 'chunk'")
    expect(src).toContain("currentEvent === 'done'")
    expect(src).toContain("currentEvent === 'error'")
  })
})

// ─── AiReviewPanel ─────────────────────────────────────────────────────────

describe('AiReviewPanel — streaming + apply', () => {
  const src = read('src/features/playbooks/components/AiReviewPanel.tsx')

  it('uses the streaming helpers, not the sync mutation helpers', () => {
    expect(src).toContain('streamAiReview')
    expect(src).toContain('streamAiApply')
    expect(src).not.toContain('reviewDefinition(detail.definition.id')
    expect(src).not.toContain('createAiDraft(')
  })

  it('uses ModelSelector and exposes mode + scope selects', () => {
    expect(src).toContain('ModelSelector')
    expect(src).toContain('MODE_OPTIONS')
    expect(src).toContain('SCOPE_OPTIONS')
    expect(src).toContain("value: 'critique'")
    expect(src).toContain("value: 'tighten'")
    expect(src).toContain("value: 'recent'")
  })

  it('tracks per-phase streaming state with abort controllers for cleanup', () => {
    expect(src).toContain('reviewAbortRef')
    expect(src).toContain('applyAbortRef')
    // Abort on unmount
    expect(src).toMatch(/useEffect\([\s\S]*?abort\(\)[\s\S]*?abort\(\)/)
  })

  it('shows a live char counter while review is streaming', () => {
    expect(src).toContain('reviewProgress')
    expect(src).toMatch(/Reviewing… \(\$\{reviewProgress\} chars\)/)
  })

  it('shows a streaming preview pane while apply is in progress', () => {
    expect(src).toContain('applyPreview')
    expect(src).toContain('ai-review-apply-preview')
    expect(src).toContain('Streaming edited body')
  })

  it('renders raw_text panel when parser failed', () => {
    expect(src).toContain('result.raw_text')
    expect(src).toContain('ai-review-raw-text')
  })

  it('Apply button calls streamAiApply with the accepted recommendations as objects', () => {
    expect(src).toContain('recommendations: acceptedRecs')
    expect(src).toMatch(/recommendations\.filter\([\s\S]*?accepted\.has/)
  })

  it('does NOT publish directly — only creates a draft via the apply path', () => {
    expect(src).not.toContain('publishDraftVersion')
    expect(src).not.toContain('publishVersion(')
  })

  it('flags stub vs llm source on the result envelope', () => {
    expect(src).toContain("reviewResult?.source === 'stub'")
    expect(src).toContain("reviewResult?.source === 'llm'")
  })

  it('displays recommendations with per-item accept checkbox', () => {
    expect(src).toContain('recommendations.map')
    expect(src).toContain('accepted')
    expect(src).toContain('toggleAccepted')
    expect(src).toContain('aria-label={`Accept ${rec.title}`}')
  })

  it('renders empty state when source=stub or no recommendations + no raw text', () => {
    expect(src).toContain('No suggestions')
    expect(src).toContain('AI review unavailable')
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

// ─── Backend service exposes streaming helpers ─────────────────────────────

describe('osAiReviewService backend hardening', () => {
  const src = read('server/services/osAiReviewService.js')

  it('exports streaming review + apply functions', () => {
    expect(src).toContain('export async function reviewDefinitionStream(')
    expect(src).toContain('export async function applyRecommendations(')
    expect(src).toContain('export async function applyRecommendationsStream(')
  })

  it('parseRecommendations distinguishes null (no envelope) from [] (empty list)', () => {
    expect(src).toMatch(/return null/)
    expect(src).toMatch(/parsed === null/)
  })

  it('builds the apply prompt with the original content and recommendations', () => {
    expect(src).toContain('buildApplyPrompt')
    expect(src).toContain('## Original content_body')
    expect(src).toContain('## Recommendations to apply')
  })

  it('parseAppliedContent extracts <content>...</content>', () => {
    expect(src).toContain('export function parseAppliedContent')
    // Source uses a regex literal: /<content>([\s\S]*?)<\/content>/i
    expect(src).toContain('/<content>([\\s\\S]*?)<\\/content>/i')
  })

  it('records apply_method=llm_reprompt in draft metadata', () => {
    expect(src).toContain("apply_method: 'llm_reprompt'")
  })

  it('injects evidence into the review prompt via osEvidenceQueryService', () => {
    expect(src).toContain('osEvidenceQueryService')
    expect(src).toContain('listAttemptsForDefinition')
    expect(src).toContain('getValidationSummary')
    expect(src).toContain('Observed runtime evidence')
  })
})

// ─── Backend route wires SSE for both phases ───────────────────────────────

describe('osDefinitions route — SSE wiring', () => {
  const src = read('server/routes/osDefinitions.js')

  it('registers streaming routes with sse:true', () => {
    expect(src).toContain('/ai-review-stream')
    expect(src).toContain('/ai-apply-stream')
    expect(src).toMatch(/\{ sse: true \}/)
  })

  it('registers a sync ai-apply route too', () => {
    expect(src).toContain("/api/os/definitions/:id/ai-apply'")
  })

  it('uses setupSseResponse + writes event:chunk / event:done / event:error', () => {
    expect(src).toContain('setupSseResponse')
    expect(src).toContain("'chunk'")
    expect(src).toContain("'done'")
    expect(src).toContain("'error'")
  })
})

// ─── files ─────────────────────────────────────────────────────────────────

describe('files', () => {
  it('AiReviewPanel exists', () => {
    expect(existsSync(join(ROOT, 'src/features/playbooks/components/AiReviewPanel.tsx'))).toBe(true)
  })
})
