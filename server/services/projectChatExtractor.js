/**
 * Project Chat extraction parser — extracts structured canvas items from assistant responses.
 * Parses <!--ps:extract ... --> tags. Same approach as canvasExtractor.js with project-specific sections.
 */

import { VALID_PROJECT_CHAT_SECTIONS } from '../constants/sections.js'

const SECTION_LABELS = {
  proposed_tasks: 'Proposed Tasks',
  task_changes: 'Task Changes',
  removals: 'Removals',
  brief_changes: 'Brief Changes',
  decisions: 'Decisions',
  questions: 'Questions',
}

/**
 * Parse assistant response to extract project chat canvas items and clean display text.
 * Content field for proposed_tasks is JSON; other sections use plain text.
 */
export function parseProjectChatExtractions(rawContent, sourceMessageId) {
  const extractions = []

  // Match all <!--ps:extract ... --> blocks
  const tagRegex = /<!--ps:extract\s*\n([\s\S]*?)-->/g
  let match

  while ((match = tagRegex.exec(rawContent)) !== null) {
    const block = match[1]
    const extraction = parseExtractionBlock(block, sourceMessageId)
    if (extraction) {
      extractions.push(extraction)
    } else {
      console.warn('[ProjectChatExtractor] Skipping malformed extraction block')
    }
  }

  // Strip extraction tags from display text
  const displayText = rawContent
    .replace(/<!--ps:extract\s*\n[\s\S]*?-->/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return { displayText, extractions }
}

/**
 * Parse a single extraction block's key-value content.
 * For proposed_tasks, content is expected to be JSON (title, stage, priority, description).
 */
function parseExtractionBlock(block, sourceMessageId) {
  const fields = {}
  const lines = block.split('\n')

  // Accumulate multi-line content (JSON may span lines)
  let currentKey = null
  let currentValue = ''

  for (const line of lines) {
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) {
      // Continuation of previous field (multi-line content)
      if (currentKey) currentValue += '\n' + line
      continue
    }
    const key = line.slice(0, colonIdx).trim().toLowerCase()
    const value = line.slice(colonIdx + 1).trim()

    // If we have a known key, save previous and start new
    if (['section', 'action', 'content'].includes(key)) {
      if (currentKey) fields[currentKey] = currentValue.trim()
      currentKey = key
      currentValue = value
    } else if (currentKey) {
      // Part of multi-line content (e.g. JSON with colons)
      currentValue += '\n' + line
    }
  }
  // Save last field
  if (currentKey) fields[currentKey] = currentValue.trim()

  // Validate required fields
  if (!fields.section || !fields.content) return null
  if (!VALID_PROJECT_CHAT_SECTIONS.includes(fields.section)) return null
  if (!fields.action || !['add', 'update', 'remove'].includes(fields.action)) {
    fields.action = 'add'
  }

  // For proposed_tasks, attempt to parse content as JSON
  let parsedContent = fields.content
  if (fields.section === 'proposed_tasks' && fields.action === 'add') {
    try {
      const json = JSON.parse(fields.content)
      // Validate task JSON has minimum fields
      if (!json.title) return null
      parsedContent = JSON.stringify(json)
    } catch {
      // If not valid JSON, treat as plain text — create a basic task structure
      parsedContent = JSON.stringify({
        title: fields.content.slice(0, 100),
        stage: 'build',
        priority: 'medium',
        description: fields.content,
      })
    }
  }

  return {
    section: fields.section,
    action: fields.action,
    content: parsedContent,
    sourceMessageId: sourceMessageId || null,
  }
}

export { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS }
