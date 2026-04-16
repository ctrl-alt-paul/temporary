/**
 * @module dex/transcriptParser
 * Parses sub-agent transcripts into structured output. Sub-agents embed
 * instructions for Dex as HTML-comment-delimited markers:
 *
 *   <!--TOOL_CALL tool="update_task"-->
 *   { "id": "...", "status": "completed" }
 *   <!--/TOOL_CALL-->
 *
 *   <!--TASK_COMPLETE-->
 *   <!--BUG_FIXES-->...<!--/BUG_FIXES-->
 *
 * Spec: docs/dex/08d-sub-agent-invocation.md §3
 */

const MAX_TOOL_CALLS = 50

const TOOL_CALL_RE = /<!--TOOL_CALL\s+tool="([a-z_][a-z0-9_]*)"-->([\s\S]*?)<!--\/TOOL_CALL-->/g
const TASK_COMPLETE_RE = /<!--TASK_COMPLETE-->/
const BUG_FIXES_RE = /<!--BUG_FIXES-->([\s\S]*?)<!--\/BUG_FIXES-->/
const TASK_PLAN_RE = /<!--TASK_PLAN([\s\S]*?)TASK_PLAN-->/
const FINAL_OUTPUT_RE = /<!--FINAL_OUTPUT-->([\s\S]*?)<!--\/FINAL_OUTPUT-->/

/**
 * @typedef {Object} ParsedToolCall
 * @property {string} tool
 * @property {object|null} input
 * @property {string|null} error   set when input couldn't be JSON-parsed
 * @property {string} raw          the original body between markers (for audit)
 */

/**
 * @typedef {Object} ParsedTranscript
 * @property {string} transcript           full raw text
 * @property {string} summary              FINAL_OUTPUT content, else trimmed tail
 * @property {boolean} completed           TASK_COMPLETE marker present
 * @property {ParsedToolCall[]} toolCalls  structured next-actions
 * @property {string|null} bugFixes        BUG_FIXES block raw text, or null
 * @property {object|null} taskPlan        parsed TASK_PLAN JSON, or null
 * @property {boolean} truncated           true if we hit the 50-call cap
 * @property {string[]} warnings           parser-level issues worth surfacing
 */

/**
 * @param {string} text
 * @returns {ParsedTranscript}
 */
export function parseTranscript(text) {
  const warnings = []
  if (typeof text !== 'string' || text.length === 0) {
    return {
      transcript: '',
      summary: '',
      completed: false,
      toolCalls: [],
      bugFixes: null,
      taskPlan: null,
      truncated: false,
      warnings: ['empty_transcript'],
    }
  }

  const toolCalls = []
  let match
  const re = new RegExp(TOOL_CALL_RE.source, 'g')
  while ((match = re.exec(text)) !== null) {
    if (toolCalls.length >= MAX_TOOL_CALLS) {
      warnings.push(`tool_call_cap_hit:${MAX_TOOL_CALLS}`)
      break
    }
    const [, toolName, body] = match
    const trimmed = body.trim()
    let input = null
    let error = null
    try {
      input = trimmed ? JSON.parse(trimmed) : {}
    } catch (err) {
      error = err.message
    }
    toolCalls.push({ tool: toolName, input, error, raw: trimmed })
  }

  const truncated = toolCalls.length >= MAX_TOOL_CALLS && re.lastIndex < text.length

  const finalMatch = FINAL_OUTPUT_RE.exec(text)
  const bugMatch = BUG_FIXES_RE.exec(text)
  const planMatch = TASK_PLAN_RE.exec(text)

  let taskPlan = null
  if (planMatch) {
    try { taskPlan = JSON.parse(planMatch[1].trim()) }
    catch (err) { warnings.push(`task_plan_unparseable:${err.message}`) }
  }

  return {
    transcript: text,
    summary: finalMatch ? finalMatch[1].trim() : lastNonMarkerBlock(text),
    completed: TASK_COMPLETE_RE.test(text),
    toolCalls,
    bugFixes: bugMatch ? bugMatch[1].trim() : null,
    taskPlan,
    truncated,
    warnings,
  }
}

/**
 * Heuristic fallback for summary when FINAL_OUTPUT marker is absent:
 * return the last substantial block (stripping marker content).
 */
function lastNonMarkerBlock(text) {
  // Remove all marker blocks first
  const stripped = text
    .replace(new RegExp(TOOL_CALL_RE.source, 'g'), '')
    .replace(BUG_FIXES_RE, '')
    .replace(TASK_PLAN_RE, '')
    .replace(TASK_COMPLETE_RE, '')
    .trim()
  if (!stripped) return ''
  const blocks = stripped.split(/\n\s*\n/).filter(b => b.trim().length > 40)
  if (blocks.length === 0) return stripped.slice(-500)
  return blocks[blocks.length - 1].trim().slice(0, 2000)
}

/** Expose cap so tests can reason about it. */
export { MAX_TOOL_CALLS }
