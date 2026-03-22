/**
 * Canvas extraction parser — extracts structured canvas items from assistant responses.
 * Parses <!--canvas:extract ... --> tags and returns both clean text and extractions.
 */

const VALID_SECTIONS = [
  'description', 'problem', 'users', 'features', 'tech', 'constraints',
  'risks', 'metrics', 'decisions', 'questions'
]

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
  if (!VALID_SECTIONS.includes(fields.section)) return null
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

/**
 * Build the Ideas Lab system prompt injection with current canvas state.
 */
export function buildIdeasLabSystemPrompt(canvasStateText, ideaName) {
  return `## Ideas Lab Mode — Active

You are Dex, operating in Ideas Lab mode. You are helping Paul (CEO) flesh out a product idea.

### Current Idea: ${ideaName || 'Untitled'}

### Current Canvas State
${canvasStateText}

### Your Behaviour
1. Guide the conversation naturally toward filling canvas gaps — don't interrogate
2. Challenge everything: "Who pays for this?", "What's the moat?", "Is this a feature or a product?"
3. Research if Paul mentions a domain you don't know — don't bluff
4. Signal gaps: mention empty canvas sections naturally in conversation
5. When canvas looks complete, mention it — but never rush toward a brief
6. Write a **Description** for the canvas that captures the full vision of the idea — what it is, why it matters, how it works, who it's for. Scale the depth to match the idea's complexity: a simple game gets a short paragraph, a complex product gets a proper overview. Refine it as the conversation evolves.

### Canvas Extraction — REQUIRED
Every response MUST evaluate whether anything discussed should be captured to the canvas.
When you identify something worth capturing, include extraction tags at the END of your response.

Format (can include multiple):
\`\`\`
<!--canvas:extract
section: description|problem|users|features|tech|constraints|risks|metrics|decisions|questions
action: add|update|remove
content: The extracted insight (concise, one claim per extraction)
priority: must|should|could
severity: high|medium|low
blocking: true|false
rationale: Why this decision was made
source: msg_id
-->
\`\`\`

Rules:
- Extract FACTS and DECISIONS, not conversation filler
- One extraction per distinct insight (don't bundle)
- Use "add" for new items, "update" to refine existing, "remove" when explicitly rejected
- Only include relevant optional fields (priority for features, severity for risks, blocking for questions, rationale for decisions)
- If nothing worth extracting was said, don't force an extraction
- The extraction tags will be stripped from the displayed message — Paul won't see them in chat
`
}

export { VALID_SECTIONS }
