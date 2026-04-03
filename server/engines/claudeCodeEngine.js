/**
 * @module claudeCodeEngine
 * Claude Code CLI engine implementation — arg building, result parsing, cleanup.
 */
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Returns the CLI command name for Claude Code.
 */
export function getCommand() {
  return 'claude'
}

/**
 * Build CLI argument array for task execution (spawnCliEngine path).
 * @param {Object} options
 * @returns {string[]}
 */
export function buildTaskArgs({ prompt, systemPromptFile, model, resumeSessionId, mode, allowedTools }) {
  const tools = allowedTools || 'Read,Write,Edit,Bash'
  const args = ['-p', prompt, '--allowedTools', tools, '--output-format', 'stream-json', '--verbose']
  if (mode) args.push('--mode', mode)
  if (resumeSessionId) args.push('--resume', resumeSessionId)
  if (!resumeSessionId && systemPromptFile) {
    args.push('--append-system-prompt-file', systemPromptFile)
  }
  if (model && model !== 'subscription-default') args.push('--model', model)
  return args
}

/**
 * Build CLI argument array for chat streaming (spawnCliChatStream path).
 * @param {Object} options
 * @returns {string[]}
 */
export function buildChatArgs({
  prompt,
  systemPromptFile,
  systemPrompt,
  model,
  resumeSessionId,
  allowedTools,
  disallowedTools = 'Write,Edit',
  jsonSchema,
  responseMode = 'streaming',
}) {
  const isStructured = responseMode === 'structured'
  const format = isStructured ? 'json' : 'stream-json'
  const tools = allowedTools || 'Read,Bash(find *),Bash(cat *),Bash(grep *),Bash(ls *)'
  const args = ['-p', prompt, '--allowedTools', tools, '--output-format', format]
  if (!isStructured) args.push('--verbose')
  if (resumeSessionId) args.push('--resume', resumeSessionId)
  if (disallowedTools) args.push('--disallowedTools', disallowedTools)
  if (!resumeSessionId) {
    if (systemPrompt) {
      args.push('--append-system-prompt', systemPrompt)
    } else if (systemPromptFile) {
      args.push('--append-system-prompt-file', systemPromptFile)
    }
  }
  if (jsonSchema && isStructured) args.push('--json-schema', jsonSchema)
  if (model && model !== 'subscription-default') args.push('--model', model)
  return args
}

/**
 * Parse stream-json output from Claude Code.
 * Looks for the final 'result' event in the NDJL stream.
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
            cost: event.total_cost_usd ?? null,
            sessionId: event.session_id || null,
            error: event.is_error ? (event.result || 'Unknown error') : null,
            durationMs: event.duration_ms || null,
            modelUsage: event.modelUsage || null,
          }
        }
      } catch { /* not JSON */ }
    }
    return { result: lastAssistantText || '', usage: {}, cost: null, sessionId: null, error: null }
  } catch {
    return { result: lastAssistantText || stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
  }
}

/**
 * Parse --output-format json output (structured mode).
 */
export function parseJsonResult(stdout) {
  try {
    const json = JSON.parse(stdout.trim())
    return {
      result: json.result || '',
      structuredOutput: json.structured_output || null,
      usage: normalizeUsage(json.usage || {}),
      cost: json.total_cost_usd ?? null,
      sessionId: json.session_id || null,
      error: json.is_error ? (json.result || 'Unknown error') : null,
    }
  } catch {
    return { result: stdout.trim(), structuredOutput: null, usage: {}, cost: null, sessionId: null, error: null }
  }
}

/**
 * Normalize Claude Code usage to common format.
 */
export function normalizeUsage(usage) {
  return {
    tokens_input: (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0),
    tokens_output: usage.output_tokens || 0,
    cache_creation: usage.cache_creation_input_tokens || 0,
    cache_read: usage.cache_read_input_tokens || 0,
    raw_input: usage.input_tokens || 0,
  }
}

/**
 * Detect rate limit from parsed result.
 */
export function detectRateLimit(parsed) {
  if (!parsed.error) return false
  const msg = parsed.error.toLowerCase()
  return msg.includes('rate limit') || msg.includes('quota') || msg.includes('429')
}

/**
 * Detect authentication errors.
 */
export function detectAuthError(parsed, stderr) {
  const combined = ((parsed.error || '') + ' ' + stderr).toLowerCase()
  if (combined.includes('not logged in') || combined.includes('authentication') || combined.includes('unauthorized')) {
    return 'Claude Code not authenticated. Re-authenticate with: claude auth login'
  }
  return null
}

/**
 * Clean up temp files after task completion.
 */
export function cleanup(taskId) {
  const systemPromptPath = join('/tmp', `ps-system-${taskId}.txt`)
  try { unlinkSync(systemPromptPath) } catch { /* already gone */ }
}
