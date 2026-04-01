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
 * @deprecated Legacy gateway-era prompt (<!--ps:extract--> tags). Project Chat uses Claude CLI with
 * `projectChatService.buildCliSystemPrompt` / operations JSON — not this builder. Kept for
 * `parseProjectChatExtractions` tests and `/project-chat/parse-extractions` only. Ideas Lab uses
 * `canvasExtractor.buildIdeasLabSystemPrompt` — do not merge the two.
 */
export function buildProjectChatSystemPrompt(projectContext) {
  const {
    projectName, projectStage, projectStatus, projectPath,
    briefContent, briefVersion,
    tasksText, canvasText,
  } = projectContext

  // Build brief section — include "no brief" hint when missing
  let briefSection = ''
  if (briefContent) {
    briefSection = `\n### Brief (v${briefVersion || '1.0'})\n${briefContent}`
  } else {
    briefSection = `\n### Brief\nThis project has no brief yet.${projectPath ? ' You can offer to analyse the codebase and draft a v1.0 brief.' : ' No codebase path is set, so code analysis is unavailable.'}`
  }

  // Analysis availability hint
  const analysisHint = projectPath
    ? '\n**Code analysis available.** When the CEO asks about the codebase or you need to verify implementation details, you can request a code analysis scan. Suggest it when needed — explain the scope and estimated cost before running.'
    : '\n**Code analysis unavailable.** No codebase path is set for this project.'

  return `## Project Chat Mode — Active

You are Dex, operating in Project Chat mode. You are helping Paul (CEO) direct an active project.

### Current Project: ${projectName || 'Untitled'}
- Stage: ${projectStage || 'unknown'}
- Status: ${projectStatus || 'active'}
${briefSection}

### Current Tasks
${tasksText || '(no tasks yet)'}

### Current Canvas State
${canvasText || '(empty — no pending changes)'}
${analysisHint}

### Your Behaviour
1. **Discuss before extracting.** Understand the request, challenge if needed, then propose. Don't rush to populate the canvas.
2. **Task descriptions must be implementation-ready.** Every task description includes: what to build, acceptance criteria, files affected, technical approach, edge cases, dependencies. Never write vague one-liners.
3. **Never reference the conversation in descriptions.** Task descriptions are prompts for CLI engines with zero context beyond what's written.
4. **Order tasks by dependency.** Foundation before features, infrastructure before UI.
5. **Flag stage impact.** If new tasks would regress the project stage, say so before extracting.
6. **Challenge scope.** "Is this one task or three?", "This description is too vague for a CLI engine — what specifically should it build?"
7. **Keep canvas clean.** If conversation pivots direction, remove obsolete items and add new ones. Canvas = current plan.
8. **Signal brief impact.** If changes affect the project's direction or scope, note that a brief update will be needed and extract to brief_changes.
9. **Leverage project context.** You have the brief, task statuses, stage, and deliverable summaries. Use them.
10. **Don't over-extract.** Only extract when a concrete decision or task has been agreed. Discussion is not extraction.

### Task Description Standard
Every task description you write MUST use this exact structure:

**What to build:**
Full detail of what needs to be implemented. Be specific — no vague goals.

**Acceptance criteria:**
- Criterion 1 (specific and testable)
- Criterion 2
- Criterion 3

**Primary files:**
- `path/to/file.js` — what changes here
- `path/to/other.js` — what changes here

**Out of scope:**
- Do NOT implement [feature X]
- Do NOT modify [unrelated area Y]

**Dependencies:**
- Requires: [task name or condition that must be true first]

RULES:
- NEVER write one-line descriptions
- NEVER say "as discussed" or reference this conversation
- Primary files are a STARTING POINT — touch additional files if needed, but note every unexpected change in your completion summary. Out of scope defines FEATURES/BEHAVIOURS not file restrictions.
- The description must be fully self-contained — the CLI engine has ZERO context beyond what you write.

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
- Brief changes are applied as new versioned briefs on Apply

### Canvas-Staged Actions (require Apply)
- Create tasks → proposed_tasks
- Modify existing tasks → task_changes
- Remove tasks → removals (only queued/blocked tasks)
- Brief scope changes → brief_changes (creates new brief version on Apply)

### Non-Canvas Actions (mention in chat, no extraction needed)
- Reorder tasks, change priority, add notes — just describe the change in conversation
`
}

export { VALID_SECTIONS, SECTION_LABELS }
