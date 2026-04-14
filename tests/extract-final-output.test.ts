/**
 * Tests for extractFinalOutput — marker-based and fallback extraction
 * of final deliverable content from streamed model text.
 */
import { describe, it, expect } from 'vitest'
import { extractFinalOutput } from '../server/utils/extractFinalOutput.js'

describe('extractFinalOutput', () => {
  // ─── Marker extraction ──────────────────────────────────────────────────

  it('extracts content between FINAL_OUTPUT markers', () => {
    const raw = `I'll read the memory file first.

Now let me check the calendar.

<!--FINAL_OUTPUT-->
Good morning! Here is your daily briefing:
- 3 meetings today
- PR #42 needs review
<!--/FINAL_OUTPUT-->

Updated the memory file with today's context.`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(true)
    expect(result.output).toContain('Good morning!')
    expect(result.output).toContain('PR #42 needs review')
    expect(result.output).not.toContain('memory file')
    expect(result.output).not.toContain('let me check')
  })

  it('extracts content between plain FINAL_OUTPUT markers', () => {
    const raw = `I'll do the work first.

FINAL_OUTPUT
✅ Smoke test passed. Final output only.
FINAL_OUTPUT

Done.`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(true)
    expect(result.output).toBe('✅ Smoke test passed. Final output only.')
  })

  it('uses the last FINAL_OUTPUT marker if multiple exist', () => {
    const raw = `<!--FINAL_OUTPUT-->
Draft output
<!--/FINAL_OUTPUT-->

Let me revise that.

<!--FINAL_OUTPUT-->
Final revised output here.
<!--/FINAL_OUTPUT-->`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(true)
    expect(result.output).toBe('Final revised output here.')
  })

  it('handles missing close tag gracefully (takes rest of text)', () => {
    const raw = `Some process text.

<!--FINAL_OUTPUT-->
Here is the actual deliverable content that was produced.`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(true)
    expect(result.output).toBe('Here is the actual deliverable content that was produced.')
  })

  it('falls back when markers exist but content is empty', () => {
    const raw = `Some process text.

<!--FINAL_OUTPUT-->
<!--/FINAL_OUTPUT-->

This is the real content block that should be captured by the fallback heuristic.`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(false)
    expect(result.output).toBe('This is the real content block that should be captured by the fallback heuristic.')
  })

  // ─── Fallback extraction ────────────────────────────────────────────────

  it('falls back to last substantial block when no markers present', () => {
    const raw = `I'll read the memory file now.

Let me check what's going on.

Here is your daily summary: 3 tasks completed, 2 pending review, pipeline is green. All systems operational.`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(false)
    expect(result.output).toContain('daily summary')
    expect(result.output).not.toContain('memory file')
  })

  it('skips process narration blocks in fallback', () => {
    const raw = `I'll start by reading the project state.

Reading the calendar data from the API endpoint now.

The quarterly review is scheduled for Friday at 2pm. Attendees: Alice, Bob, Charlie. Agenda includes budget review and roadmap planning.

Done updating the memory file.`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(false)
    expect(result.output).toContain('quarterly review')
  })

  it('returns last block if all blocks look like narration', () => {
    const raw = `I'll check the status.

Done.`

    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(false)
    expect(result.output).toBe('Done.')
  })

  // ─── Edge cases ─────────────────────────────────────────────────────────

  it('returns empty output for null input', () => {
    expect(extractFinalOutput(null as any)).toEqual({ output: '', markerFound: false })
  })

  it('returns empty output for empty string', () => {
    expect(extractFinalOutput('')).toEqual({ output: '', markerFound: false })
  })

  it('returns empty output for undefined input', () => {
    expect(extractFinalOutput(undefined as any)).toEqual({ output: '', markerFound: false })
  })

  it('handles text with only whitespace', () => {
    const result = extractFinalOutput('   \n\n   ')
    expect(result.markerFound).toBe(false)
    expect(result.output).toBe('')
  })

  it('handles single block of text (no double-newlines)', () => {
    const raw = 'Single block of text that should be returned as-is from the extraction process.'
    const result = extractFinalOutput(raw)
    expect(result.markerFound).toBe(false)
    expect(result.output).toBe(raw)
  })
})
