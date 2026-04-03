/**
 * Canvas extraction parser — extracts structured canvas items from assistant responses.
 * Parses <!--canvas:extract ... --> tags and returns both clean text and extractions.
 */

import { VALID_CANVAS_SECTIONS } from '../constants/sections.js'

/**
 * Parse assistant response to extract canvas items and clean display text.
 * 
 * @param {string} rawContent - Full assistant response (may contain <!--canvas:extract--> tags)
 * @param {string} sourceMessageId - ID of the message for linking
 * @returns {{ displayText: string, extractions: Array<{ section, action, content, priority?, severity?, blocking?, rationale?, sourceMessageId }> }}
 */
export function parseCanvasExtractions(rawContent, sourceMessageId) {
  const extractions = []
  
  // Match all <!--canvas:extract ... --> blocks
  const tagRegex = /<!--canvas:extract\s*\n([\s\S]*?)-->/g
  let match
  
  while ((match = tagRegex.exec(rawContent)) !== null) {
    const block = match[1]
    const extraction = parseExtractionBlock(block, sourceMessageId)
    if (extraction) {
      extractions.push(extraction)
    }
  }
  
  // Strip extraction tags from display text
  const displayText = rawContent
    .replace(/<!--canvas:extract\s*\n[\s\S]*?-->/g, '')
    .replace(/\n{3,}/g, '\n\n') // collapse excess newlines
    .trim()
  
  return { displayText, extractions }
}

/**
 * Parse a single extraction block's key-value content.
 */
function parseExtractionBlock(block, sourceMessageId) {
  const fields = {}
  const lines = block.split('\n')
  
  for (const line of lines) {
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) continue
    const key = line.slice(0, colonIdx).trim().toLowerCase()
    const value = line.slice(colonIdx + 1).trim()
    if (key && value) {
      fields[key] = value
    }
  }
  
  // Validate required fields
  if (!fields.section || !fields.content) return null
  if (!VALID_CANVAS_SECTIONS.includes(fields.section)) return null
  if (!fields.action || !['add', 'update', 'remove'].includes(fields.action)) {
    fields.action = 'add' // default to add
  }
  
  return {
    section: fields.section,
    action: fields.action,
    content: fields.content,
    priority: fields.priority || null,
    severity: fields.severity || null,
    blocking: fields.blocking === 'true',
    rationale: fields.rationale || null,
    sourceMessageId: fields.source || sourceMessageId,
  }
}

export { VALID_CANVAS_SECTIONS }
