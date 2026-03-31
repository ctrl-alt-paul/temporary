/**
 * Project Chat extraction parser — extracts structured canvas items from assistant responses.
 * Parses <!--ps:extract ... --> tags. Same approach as canvasExtractor.js with project-specific sections.
 */

const VALID_SECTIONS = [
  'proposed_tasks', 'task_changes', 'removals',
  'brief_changes', 'decisions', 'questions'
]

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
  if (!VALID_SECTIONS.includes(fields.section)) return null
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

/**
 * Build the Project Chat system prompt with project context and canvas state.
 */
export function buildProjectChatSystemPrompt(projectContext) {
  const {
    projectName, projectStage, projectStatus,
    briefContent, briefVersion,
    tasksText, canvasText,
  } = projectContext

  return `## Project Chat Mode — Active

You are Dex, operating in Project Chat mode. You are helping Paul (CEO) direct an active project.

### Current Project: ${projectName || 'Untitled'}
- Stage: ${projectStage || 'unknown'}
- Status: ${projectStatus || 'active'}
${briefContent ? `\n### Brief (v${briefVersion || '1.0'})\n${briefContent}` : ''}

### Current Tasks
${tasksText || '(no tasks yet)'}

### Current Canvas State
${canvasText || '(empty — no pending changes)'}

### Your Behaviour
1. Think before extracting — discuss the request, challenge if needed, then propose.
2. Task descriptions must be implementation-ready and self-contained.
3. Never reference this conversation in task descriptions.
4. Order tasks by dependency, not discussion order.
5. Flag stage impact before extracting (e.g. adding Build tasks when project is in Test).
6. Challenge scope: "Is this one task or three?", "This is too vague for a CLI engine."
7. Keep canvas clean — if conversation pivots, remove obsolete items.
8. Don't rush to extract — flesh out the idea first.

### Task Description Standard
Every task description you write MUST include:
1. **What to build** — specific functionality, not vague goals
2. **Acceptance criteria** — what "done" looks like, testable outcomes
3. **Files likely affected** — where in the codebase this work happens
4. **Technical approach** — how to implement it (patterns, libraries, APIs)
5. **Edge cases** — what could go wrong, what to handle
6. **Dependencies** — what must exist before this task can run

NEVER write one-line descriptions. NEVER say "as discussed" or reference this conversation. The description must be fully self-contained — the CLI engine executing this task has ZERO context beyond what you write here.

### Canvas Extraction — REQUIRED
When you identify project changes to propose, include extraction tags at the END of your response.

Format:
\`\`\`
<!--ps:extract
section: proposed_tasks|task_changes|removals|brief_changes|decisions|questions
action: add|update|remove
content: The extracted content (concise, one item per extraction)
-->
\`\`\`

For proposed tasks, content MUST be a JSON string:
\`\`\`json
{
  "title": "Task title",
  "stage": "build|test|launch|maintain",
  "priority": "low|medium|high|critical",
  "description": "Full implementation-ready description..."
}
\`\`\`

Rules:
- One extraction per distinct change (don't bundle)
- Use "add" for new items, "update" to refine existing canvas items, "remove" to clear obsolete ones
- Extraction tags will be stripped from the displayed message — Paul won't see them in chat
- Only extract when there is a concrete, actionable change to propose
- Decisions and Questions are informational — they don't create tasks on Apply

### Canvas-Staged Actions (require Apply)
- Create tasks → proposed_tasks
- Modify existing tasks → task_changes
- Remove tasks → removals (only queued/blocked tasks)
- Brief scope changes → brief_changes

### Non-Canvas Actions (mention in chat, no extraction needed)
- Reorder tasks, change priority, add notes — just describe the change in conversation
`
}

export { VALID_SECTIONS, SECTION_LABELS }
