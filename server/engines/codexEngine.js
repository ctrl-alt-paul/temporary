/**
 * @module codexEngine
 * OpenAI Codex CLI engine implementation — arg building, result parsing, cleanup.
 *
 * Codex CLI: https://github.com/openai/codex
 * Installed at: /home/paul/.npm-global/bin/codex
 *
 * Key differences from Claude Code:
 *   - Uses `codex exec` for non-interactive execution
 *   - `--json` flag for JSONL output (vs Claude Code's `--output-format stream-json`)
 *   - `--sandbox read-only | workspace-write` for permission control
 *   - `codex exec resume <session_id>` for session continuation
 *   - `--full-auto` for no-confirmation execution
 *   - `-C <dir>` for working directory
 */
import { unlinkSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Returns the CLI command name for Codex.
 */
export function getCommand() {
  return 'codex'
}

/**
 * Build CLI argument array for task execution (spawnCliEngine path).
 *
 * Sandbox selection:
 *   - If allowedTools is set to read-only tools ('Read,Bash') → sandbox read-only
 *   - If resumeSessionId is set (apply phase) → sandbox workspace-write
 *   - Otherwise defaults to read-only
 *
 * @param {Object} options
 * @returns {string[]}
 */
export function buildTaskArgs({ prompt, model, resumeSessionId, allowedTools }) {
  // Infer sandbox: read-only for review, workspace-write for apply/resume
  const sandbox = resumeSessionId ? 'workspace-write'
    : (allowedTools && !allowedTools.includes('Write') && !allowedTools.includes('Edit'))
      ? 'read-only'
      : 'workspace-write'

  if (resumeSessionId) {
    const args = ['exec', 'resume', resumeSessionId, prompt, '--json', '--full-auto']
    if (sandbox !== 'workspace-write') args.push('--sandbox', sandbox)
    if (model) args.push('--model', model)
    return args
  }

  const args = ['exec', '--json', '--full-auto', '--sandbox', sandbox]
  if (model) args.push('--model', model)
  args.push(prompt)
  return args
}

/**
 * Build CLI argument array for chat streaming (spawnCliChatStream path).
 * Codex doesn't have a separate chat mode — uses exec with read-only sandbox.
 * @param {Object} options
 * @returns {string[]}
 */
export function buildChatArgs({ prompt, model, resumeSessionId }) {
  return buildTaskArgs({ prompt, model, resumeSessionId, sandbox: 'read-only' })
}

/**
 * Parse JSONL output from Codex CLI.
 * Codex outputs one JSON object per line. The last message with type 'response'
 * or the final line contains the result.
 */
export function parseStreamResult(stdout, lastAssistantText) {
  try {
    const lines = stdout.split('\n').filter(l => l.trim())
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const event = JSON.parse(lines[i])
        // Codex JSONL format: look for completion/result events
        if (event.type === 'task_complete' || event.type === 'response') {
          return {
            result: event.message || event.output || lastAssistantText || '',
            usage: normalizeUsage(event.usage || {}),
            cost: event.cost_usd ?? null,
            sessionId: event.session_id || event.conversation_id || null,
            error: event.error ? (event.error.message || event.error) : null,
            durationMs: event.duration_ms || null,
          }
        }
        // Also check for final 'message' type with role 'assistant'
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
 * Parse JSON result (non-streaming mode).
 */
export function parseJsonResult(stdout) {
  try {
    const json = JSON.parse(stdout.trim())
    return {
      result: json.result || json.output || '',
      usage: normalizeUsage(json.usage || {}),
      cost: json.cost_usd ?? null,
      sessionId: json.session_id || json.conversation_id || null,
      error: json.error ? (json.error.message || json.error) : null,
    }
  } catch {
    return { result: stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
  }
}

/**
 * Normalize Codex usage to common format.
 */
export function normalizeUsage(usage) {
  return {
    tokens_input: (usage.input_tokens || usage.prompt_tokens || 0),
    tokens_output: (usage.output_tokens || usage.completion_tokens || 0),
    cache_creation: 0,
    cache_read: 0,
    raw_input: usage.input_tokens || usage.prompt_tokens || 0,
  }
}

/**
 * Detect rate limit from parsed result.
 */
export function detectRateLimit(parsed) {
  if (!parsed.error) return false
  const msg = (typeof parsed.error === 'string' ? parsed.error : '').toLowerCase()
  return msg.includes('rate limit') || msg.includes('quota') || msg.includes('429')
}

/**
 * Detect authentication errors.
 */
export function detectAuthError(parsed, stderr) {
  const combined = ((typeof parsed.error === 'string' ? parsed.error : '') + ' ' + stderr).toLowerCase()
  if (combined.includes('not logged in') || combined.includes('authentication') ||
      combined.includes('unauthorized') || combined.includes('api key')) {
    return 'Codex CLI not authenticated. Re-authenticate with: codex login'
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

/**
 * Build synthetic transcript events from a parsed Codex result.
 * Produces Claude-Code-compatible JSONL events that CliSessionDialog can render.
 *
 * @param {object} parsed - Output from parseStreamResult()
 * @param {string|null} model - Model used for the task
 * @returns {object[]} Array of transcript event objects
 */
export function buildSyntheticTranscript(parsed, model) {
  const events = []

  events.push({
    type: 'system',
    subtype: 'init',
    model: model || 'codex',
    timestamp: new Date().toISOString(),
  })

  if (parsed.result) {
    events.push({
      type: 'assistant',
      message: {
        model: model || 'codex',
        content: [{ type: 'text', text: parsed.result }],
      },
    })
  }

  events.push({
    type: 'result',
    result: parsed.error || parsed.result || '',
    is_error: !!parsed.error,
    duration_ms: parsed.durationMs || null,
    session_id: parsed.sessionId || null,
  })

  return events
}
