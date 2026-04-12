/**
 * @module cursorEngine
 * Cursor CLI engine implementation — arg building, result parsing, cleanup.
 */
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Returns the CLI command name for Cursor.
 */
export function getCommand() {
  return 'agent'
}

/**
 * Build CLI argument array for task execution (spawnCliEngine path).
 * @param {Object} options
 * @returns {string[]}
 */
export function buildTaskArgs({ prompt, model }) {
  const args = ['-p', '-f', '--output-format', 'json']
  if (model && model !== 'subscription-default') args.push('--model', model)
  args.push(prompt)
  return args
}

/**
 * Build CLI argument array for chat streaming (spawnCliChatStream path).
 * Cursor agent supports -p (print) + --output-format stream-json + --resume.
 * @param {Object} options
 * @returns {string[]}
 */
export function buildChatArgs({ prompt, model, resumeSessionId, systemPrompt }) {
  const args = ['-p', '--output-format', 'stream-json']
  if (model && model !== 'subscription-default') args.push('--model', model)
  if (resumeSessionId) args.push('--resume', resumeSessionId)
  // Cursor doesn't have --append-system-prompt; system prompt goes via .cursor/rules/
  // For chat, we prepend it to the prompt instead
  const effectivePrompt = systemPrompt ? `${systemPrompt}\n\n---\n\n${prompt}` : prompt
  args.push(effectivePrompt)
  return args
}

/**
 * Parse streaming JSONL output from Cursor agent (stream-json format).
 * Same pattern as Codex — events are newline-delimited JSON.
 */
export function parseStreamResult(stdout, lastAssistantText) {
  try {
    const lines = stdout.split('\n').filter(l => l.trim())
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const event = JSON.parse(lines[i])
        if (event.type === 'result') {
          return {
            result: event.result || lastAssistantText || '',
            usage: normalizeUsage(event.usage || {}),
            cost: null,
            sessionId: event.session_id || null,
            error: event.is_error ? (event.result || 'Unknown error') : null,
            durationMs: event.duration_ms || null,
          }
        }
        if (event.type === 'message' && event.role === 'assistant') {
          lastAssistantText = event.content || lastAssistantText
        }
      } catch { /* not JSON */ }
    }
    return { result: lastAssistantText || '', usage: {}, cost: null, sessionId: null, error: null }
  } catch {
    return { result: lastAssistantText || stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
  }
}

/**
 * Parse CLI JSON output into a normalized result object.
 */
export function parseResult(stdout) {
  try {
    const jsonMatch = findLastJson(stdout)
    if (!jsonMatch) {
      return { result: stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
    }
    const json = JSON.parse(jsonMatch)
    return {
      result: json.result || '',
      usage: normalizeUsage(json.usage || {}),
      cost: null,  // Cursor doesn't return cost
      sessionId: json.session_id || null,
      error: json.is_error ? (json.result || 'Unknown error') : null,
      durationMs: json.duration_ms || null,
    }
  } catch {
    return { result: stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
  }
}

/**
 * Normalize Cursor usage to common format.
 */
export function normalizeUsage(usage) {
  return {
    tokens_input: (usage.inputTokens || 0) + (usage.cacheReadTokens || 0),
    tokens_output: usage.outputTokens || 0,
    cache_creation: usage.cacheWriteTokens || 0,
    cache_read: usage.cacheReadTokens || 0,
    raw_input: usage.inputTokens || 0,
  }
}

/**
 * Detect authentication errors.
 */
export function detectAuthError(parsed, stderr) {
  const combined = ((parsed.error || '') + ' ' + stderr).toLowerCase()
  if (combined.includes('not logged in') || combined.includes('authentication') || combined.includes('unauthorized')) {
    return 'Cursor CLI not authenticated. Re-authenticate with: agent login'
  }
  return null
}

/**
 * Clean up temp files after task completion.
 */
export function cleanup(taskId, projectPath) {
  const systemPromptPath = join('/tmp', `ps-system-${taskId}.txt`)
  try { unlinkSync(systemPromptPath) } catch { /* already gone */ }
  if (projectPath) {
    const taskMdc = join(projectPath, '.cursor', 'rules', 'task.mdc')
    try { unlinkSync(taskMdc) } catch { /* already gone */ }
  }
}

/**
 * Build synthetic transcript events from a parsed Cursor result.
 * Produces Claude-Code-compatible JSONL events that CliSessionDialog can render.
 *
 * @param {object} parsed - Output from parseResult()
 * @param {string|null} model - Model used for the task
 * @returns {object[]} Array of transcript event objects
 */
export function buildSyntheticTranscript(parsed, model) {
  const events = []

  // Init event
  events.push({
    type: 'system',
    subtype: 'init',
    model: model || 'cursor',
    timestamp: new Date().toISOString(),
  })

  // Assistant message with result text
  if (parsed.result) {
    events.push({
      type: 'assistant',
      message: {
        model: model || 'cursor',
        content: [{ type: 'text', text: parsed.result }],
      },
    })
  }

  // Result event
  events.push({
    type: 'result',
    result: parsed.error || parsed.result || '',
    is_error: !!parsed.error,
    duration_ms: parsed.durationMs || null,
    session_id: parsed.sessionId || null,
  })

  return events
}

/**
 * Find the last complete JSON object in a string.
 */
function findLastJson(text) {
  let depth = 0
  let end = -1
  let start = -1
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === '}') {
      if (end === -1) end = i
      depth++
    } else if (text[i] === '{') {
      depth--
      if (depth === 0) { start = i; break }
    }
  }
  if (start !== -1 && end !== -1) return text.slice(start, end + 1)
  return null
}
