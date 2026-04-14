/**
 * Extracts final user-facing output from streamed model text for scheduled general jobs.
 * Supports an explicit marker contract; falls back to last substantial text block.
 */

const OPEN_TAG = '<!--FINAL_OUTPUT-->'
const CLOSE_TAG = '<!--/FINAL_OUTPUT-->'

/**
 * Extract the final deliverable content from raw model output.
 * If the model wrapped its answer in FINAL_OUTPUT markers, return that content.
 * Otherwise fall back to the last substantial text block (heuristic).
 * @param {string} rawText - Full streamed text from the model
 * @returns {{ output: string, markerFound: boolean }}
 */
export function extractFinalOutput(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { output: '', markerFound: false }
  }

  const openIdx = rawText.lastIndexOf(OPEN_TAG)
  if (openIdx !== -1) {
    const contentStart = openIdx + OPEN_TAG.length
    const closeIdx = rawText.indexOf(CLOSE_TAG, contentStart)
    const content = closeIdx !== -1
      ? rawText.slice(contentStart, closeIdx).trim()
      : rawText.slice(contentStart).trim()

    if (content.length > 0) {
      return { output: content, markerFound: true }
    }
  }

  return { output: fallbackExtract(rawText), markerFound: false }
}

/**
 * Heuristic fallback: return the last substantial text block.
 * Splits on double-newlines and takes the last block that looks like
 * real content (>40 chars, not a tool-call or process narration line).
 * @param {string} text
 * @returns {string}
 */
function fallbackExtract(text) {
  const blocks = text.split(/\n{2,}/).map(b => b.trim()).filter(Boolean)
  if (blocks.length === 0) return text.trim()

  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i]
    if (block.length >= 40 && !isProcessNarration(block)) {
      return block
    }
  }

  return blocks[blocks.length - 1]
}

const NARRATION_PATTERNS = [
  /^(I'll |I will |Let me |Now I |First,? I |Next,? I )/im,
  /^(Reading |Checking |Looking |Searching |Opening |Loading )/im,
  /^(Done|Finished|Complete|Updated the memory)/im,
]

/** @param {string} block */
function isProcessNarration(block) {
  const firstLine = block.split('\n')[0]
  return NARRATION_PATTERNS.some(p => p.test(firstLine))
}
