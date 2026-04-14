/**
 * Extracts final user-facing output from streamed model text for scheduled general jobs.
 * Supports explicit marker contracts and falls back to the last substantial text block.
 */

const HTML_OPEN_TAG = '<!--FINAL_OUTPUT-->'
const HTML_CLOSE_TAG = '<!--/FINAL_OUTPUT-->'
const PLAIN_MARKER = 'FINAL_OUTPUT'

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

  const htmlMarked = extractHtmlCommentMarkers(rawText)
  if (htmlMarked) return { output: htmlMarked, markerFound: true }

  const plainMarked = extractPlainLineMarkers(rawText)
  if (plainMarked) return { output: plainMarked, markerFound: true }

  return { output: fallbackExtract(rawText), markerFound: false }
}

/** @param {string} rawText */
function extractHtmlCommentMarkers(rawText) {
  const openIdx = rawText.lastIndexOf(HTML_OPEN_TAG)
  if (openIdx === -1) return ''

  const contentStart = openIdx + HTML_OPEN_TAG.length
  const closeIdx = rawText.indexOf(HTML_CLOSE_TAG, contentStart)
  const content = closeIdx !== -1
    ? rawText.slice(contentStart, closeIdx).trim()
    : rawText.slice(contentStart).trim()

  return content || ''
}

/** @param {string} rawText */
function extractPlainLineMarkers(rawText) {
  const lines = rawText.split('\n')
  const markerLines = []

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === PLAIN_MARKER) markerLines.push(i)
  }

  if (markerLines.length < 2) return ''

  const start = markerLines[markerLines.length - 2] + 1
  const end = markerLines[markerLines.length - 1]
  const content = lines.slice(start, end).join('\n').trim()
  return content || ''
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
