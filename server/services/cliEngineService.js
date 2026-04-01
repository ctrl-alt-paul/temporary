/**
 * CLI Engine Service — unified interface for spawning Claude Code and Cursor CLI
 * as execution engines for engineering tasks.
 *
 * Uses Node.js child_process.spawn() directly — runs server-side in the PS backend.
 * NOT the OC agent's exec tool; not subject to OpenClaw capability restrictions.
 */
import { spawn, exec as execCb } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFileSync, unlinkSync, existsSync, mkdirSync, readFileSync as readFileSyncFs, appendFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const execAsync = promisify(execCb)

// ─── Constants ──────────────────────────────────────────────────────────────

const DEFAULT_HARD_TIMEOUT_MS = 600_000  // 10 min
const STALL_WARN_MS = 90_000             // 90s no output → warn
const STALL_KILL_MS = 180_000            // 180s no output → kill
const TEST_TIMEOUT_MS = 60_000           // 60s for test command

const VALID_ENGINES = ['openclaw', 'claude-code', 'cursor', 'auto']

// CLI transcript log directory
const CLI_LOGS_DIR = join(homedir(), '.openclaw/workspace/projects/mission-control/server/data/cli-logs')

/** Ensure the CLI logs directory exists. */
function ensureCliLogsDir() {
  if (!existsSync(CLI_LOGS_DIR)) mkdirSync(CLI_LOGS_DIR, { recursive: true })
}

/** Get transcript file path for a task attempt. */
export function getTranscriptPath(taskId, attempt = 1) {
  return join(CLI_LOGS_DIR, `${taskId}-${attempt}.jsonl`)
}

/** Delete all CLI transcript files for a task (all attempts). */
export function deleteTaskTranscripts(taskId) {
  if (!existsSync(CLI_LOGS_DIR)) return 0
  let deleted = 0
  try {
    const files = readdirSync(CLI_LOGS_DIR).filter(f => f.startsWith(`${taskId}-`) && f.endsWith('.jsonl'))
    for (const file of files) {
      try { unlinkSync(join(CLI_LOGS_DIR, file)); deleted++ } catch { /* best effort */ }
    }
  } catch { /* dir may not exist */ }
  return deleted
}

/** Read transcript events from disk. Returns array of parsed events. */
export function readTranscript(taskId, attempt = 1) {
  const filePath = getTranscriptPath(taskId, attempt)
  if (!existsSync(filePath)) return []
  try {
    const raw = readFileSyncFs(filePath, 'utf8')
    return raw.trim().split('\n').filter(Boolean).map(line => {
      try { return JSON.parse(line) } catch { return null }
    }).filter(Boolean)
  } catch { return [] }
}

/** Build a compact transcript summary (last N meaningful events). */
function buildTranscriptSummary(events, maxEvents = 25) {
  const dominated = events.filter(e =>
    e.type === 'assistant' || e.type === 'tool_use' || e.type === 'tool_result' || e.type === 'result'
  ).slice(-maxEvents)
  return JSON.stringify(dominated)
}

// ─── Model Registry ─────────────────────────────────────────────────────────
//
// Claude Code: aliases from `claude --help` + verified via `claude -p --model <alias>`.
//   No list command — these are the Anthropic model aliases Claude Code accepts.
//
// Cursor: populated dynamically via `agent --list-models`.
//   CURSOR_MODELS below is the static fallback — refreshed via fetchCursorModels().

const CLAUDE_CODE_MODELS = [
  { id: 'opus', label: 'Opus 4.6' },
  { id: 'sonnet', label: 'Sonnet 4.6' },
  { id: 'haiku', label: 'Haiku 4.5' },
]

// Static fallback — the full live list is fetched on demand by fetchCursorModels()
const CURSOR_MODELS_FALLBACK = [
  // ── Cursor native ──
  { id: 'auto', label: 'Auto', group: 'Cursor' },
  { id: 'composer-2-fast', label: 'Composer 2 Fast', group: 'Cursor' },
  { id: 'composer-2', label: 'Composer 2', group: 'Cursor' },
  { id: 'composer-1.5', label: 'Composer 1.5', group: 'Cursor' },
  // ── Claude ──
  { id: 'claude-4.6-opus-high-thinking', label: 'Opus 4.6 1M Thinking', group: 'Claude' },
  { id: 'claude-4.6-opus-high', label: 'Opus 4.6 1M', group: 'Claude' },
  { id: 'claude-4.6-opus-max', label: 'Opus 4.6 1M Max', group: 'Claude' },
  { id: 'claude-4.6-opus-max-thinking', label: 'Opus 4.6 1M Max Thinking', group: 'Claude' },
  { id: 'claude-4.6-sonnet-medium', label: 'Sonnet 4.6 1M', group: 'Claude' },
  { id: 'claude-4.6-sonnet-medium-thinking', label: 'Sonnet 4.6 1M Thinking', group: 'Claude' },
  { id: 'claude-4.5-opus-high', label: 'Opus 4.5', group: 'Claude' },
  { id: 'claude-4.5-opus-high-thinking', label: 'Opus 4.5 Thinking', group: 'Claude' },
  { id: 'claude-4.5-sonnet', label: 'Sonnet 4.5 1M', group: 'Claude' },
  { id: 'claude-4.5-sonnet-thinking', label: 'Sonnet 4.5 1M Thinking', group: 'Claude' },
  { id: 'claude-4-sonnet', label: 'Sonnet 4', group: 'Claude' },
  { id: 'claude-4-sonnet-1m', label: 'Sonnet 4 1M', group: 'Claude' },
  { id: 'claude-4-sonnet-thinking', label: 'Sonnet 4 Thinking', group: 'Claude' },
  { id: 'claude-4-sonnet-1m-thinking', label: 'Sonnet 4 1M Thinking', group: 'Claude' },
  // ── GPT ──
  { id: 'gpt-5.4-medium', label: 'GPT-5.4 1M', group: 'GPT' },
  { id: 'gpt-5.4-medium-fast', label: 'GPT-5.4 Fast', group: 'GPT' },
  { id: 'gpt-5.4-high', label: 'GPT-5.4 1M High', group: 'GPT' },
  { id: 'gpt-5.4-high-fast', label: 'GPT-5.4 High Fast', group: 'GPT' },
  { id: 'gpt-5.4-xhigh', label: 'GPT-5.4 1M Extra High', group: 'GPT' },
  { id: 'gpt-5.4-xhigh-fast', label: 'GPT-5.4 Extra High Fast', group: 'GPT' },
  { id: 'gpt-5.4-low', label: 'GPT-5.4 1M Low', group: 'GPT' },
  { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', group: 'GPT' },
  { id: 'gpt-5.3-codex-high', label: 'GPT-5.3 Codex High', group: 'GPT' },
  { id: 'gpt-5.3-codex-fast', label: 'GPT-5.3 Codex Fast', group: 'GPT' },
  { id: 'gpt-5.2', label: 'GPT-5.2', group: 'GPT' },
  { id: 'gpt-5.2-high', label: 'GPT-5.2 High', group: 'GPT' },
  { id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', group: 'GPT' },
  { id: 'gpt-5.2-codex-high', label: 'GPT-5.2 Codex High', group: 'GPT' },
  { id: 'gpt-5.1', label: 'GPT-5.1', group: 'GPT' },
  { id: 'gpt-5.1-high', label: 'GPT-5.1 High', group: 'GPT' },
  { id: 'gpt-5-mini', label: 'GPT-5 Mini', group: 'GPT' },
  // ── GPT Mini/Nano ──
  { id: 'gpt-5.4-mini-medium', label: 'GPT-5.4 Mini', group: 'GPT Mini' },
  { id: 'gpt-5.4-mini-high', label: 'GPT-5.4 Mini High', group: 'GPT Mini' },
  { id: 'gpt-5.4-nano-medium', label: 'GPT-5.4 Nano', group: 'GPT Mini' },
  { id: 'gpt-5.4-nano-high', label: 'GPT-5.4 Nano High', group: 'GPT Mini' },
  // ── Other ──
  { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro', group: 'Other' },
  { id: 'gemini-3-flash', label: 'Gemini 3 Flash', group: 'Other' },
  { id: 'grok-4-20', label: 'Grok 4.20', group: 'Other' },
  { id: 'grok-4-20-thinking', label: 'Grok 4.20 Thinking', group: 'Other' },
  { id: 'kimi-k2.5', label: 'Kimi K2.5', group: 'Other' },
]

// Cached cursor models (populated by fetchCursorModels)
let _cachedCursorModels = null
let _cursorModelsFetchedAt = 0
const CURSOR_CACHE_TTL_MS = 3600_000  // 1 hour

export const ENGINE_MODELS = {
  'openclaw': [],  // Uses gateway models — fetched separately via models.list
  get 'claude-code'() { return CLAUDE_CODE_MODELS },
  get 'cursor'() { return _cachedCursorModels || CURSOR_MODELS_FALLBACK },
}

/**
 * Fetch live Cursor model list via `agent --list-models`.
 * Returns parsed models array. Caches for 1 hour.
 */
export async function fetchCursorModels() {
  if (_cachedCursorModels && Date.now() - _cursorModelsFetchedAt < CURSOR_CACHE_TTL_MS) {
    return _cachedCursorModels
  }

  try {
    const { stdout } = await execAsync('agent --list-models 2>&1', { timeout: 15_000 })
    const models = []
    const lines = stdout.split('\n')

    for (const line of lines) {
      // Format: "model-id - Label  (optional info)"
      const match = line.match(/^([a-z0-9][\w.-]+)\s+-\s+(.+)$/i)
      if (!match) continue

      const id = match[1].trim()
      let label = match[2].trim()
      // Strip trailing metadata like "(current, default)"
      label = label.replace(/\s*\(.*?\)\s*$/, '').trim()

      // Assign group based on id prefix
      let group = 'Other'
      if (id.startsWith('composer') || id === 'auto') group = 'Cursor'
      else if (id.startsWith('claude')) group = 'Claude'
      else if (id.startsWith('gpt-5.4-mini') || id.startsWith('gpt-5.4-nano')) group = 'GPT Mini'
      else if (id.startsWith('gpt')) group = 'GPT'
      else if (id.startsWith('gemini')) group = 'Other'
      else if (id.startsWith('grok')) group = 'Other'

      models.push({ id, label, group })
    }

    if (models.length > 0) {
      _cachedCursorModels = models
      _cursorModelsFetchedAt = Date.now()
      return models
    }
  } catch (err) {
    console.warn('[CliEngine] Failed to fetch Cursor models:', err.message)
  }

  return CURSOR_MODELS_FALLBACK
}

// ─── Engine Availability Check ──────────────────────────────────────────────

/**
 * Check if a CLI engine is installed and accessible.
 * Returns { available: true } or { available: false, reason: string }
 */
export async function checkEngineAvailability(engine) {
  if (engine === 'openclaw') return { available: true }

  const cmd = engine === 'claude-code' ? 'claude' : 'agent'
  try {
    await execAsync(`which ${cmd}`)
    return { available: true }
  } catch {
    return { available: false, reason: `${cmd} CLI not found in PATH` }
  }
}

/**
 * Check if a CLI engine is authenticated.
 * Returns { authenticated: true } or { authenticated: false, reason: string }
 */
export async function checkEngineAuth(engine) {
  if (engine === 'openclaw') return { authenticated: true }

  if (engine === 'claude-code') {
    try {
      const { stdout } = await execAsync('claude auth status 2>&1', { timeout: 10_000 })
      console.log(`[CliEngine] claude auth status output: ${stdout.trim().slice(0, 200)}`)
      // Claude auth status returns JSON with "loggedIn": true
      if (stdout.includes('"loggedIn": true') || stdout.includes('"loggedIn":true') || stdout.toLowerCase().includes('logged in') || stdout.toLowerCase().includes('authenticated')) {
        return { authenticated: true }
      }
      return { authenticated: false, reason: 'Claude Code not authenticated. Run: claude auth login' }
    } catch (err) {
      console.log(`[CliEngine] claude auth check error: ${err.message}`)
      return { authenticated: false, reason: 'Claude Code auth check failed. Run: claude auth login' }
    }
  }

  if (engine === 'cursor') {
    // Cursor auth via API key env var or config file
    if (process.env.CURSOR_API_KEY) return { authenticated: true }
    const configPath = join(homedir(), '.cursor', 'cli-config.json')
    if (existsSync(configPath)) return { authenticated: true }
    return { authenticated: false, reason: 'Cursor CLI not configured. Set CURSOR_API_KEY or run: agent login' }
  }

  return { authenticated: false, reason: `Unknown engine: ${engine}` }
}

// ─── Engine Resolution ──────────────────────────────────────────────────────

/**
 * Resolve the effective engine for a task.
 * Priority: task.engine_override → stage engine_override → project.build_engine → auto resolution
 *
 * @param {object} project - Project row from DB
 * @param {object} task - Task row (needs engine_override, stage)
 * @param {string} [stageEngineOverride] - Pre-resolved stage engine override (optional — avoids circular import)
 */
export function getEffectiveEngine(project, task, stageEngineOverride = null) {
  // Task-level override takes priority
  if (task.engine_override && VALID_ENGINES.includes(task.engine_override)) {
    return resolveAutoEngine(task.engine_override, task.stage)
  }

  // Stage-level override (passed in from caller to avoid circular import with stageSettingsService)
  if (stageEngineOverride && VALID_ENGINES.includes(stageEngineOverride)) {
    return resolveAutoEngine(stageEngineOverride, task.stage)
  }

  const projectEngine = project.build_engine || 'openclaw'
  return resolveAutoEngine(projectEngine, task.stage)
}

/**
 * Resolve "auto" engine to a concrete engine based on stage.
 * Auto: build → claude-code, everything else → openclaw
 */
function resolveAutoEngine(engine, stage) {
  if (engine !== 'auto') return engine
  return stage === 'build' ? 'claude-code' : 'openclaw'
}

/**
 * Resolve the effective model for a CLI engine task.
 * Priority: task.model_override → stage model → engine default
 */
export function getEffectiveModel(engine, task, stageModelOverride) {
  if (task.model_override) return task.model_override
  if (stageModelOverride) return stageModelOverride

  // Engine defaults
  if (engine === 'cursor') return 'claude-4.6-sonnet-medium'
  if (engine === 'claude-code') return null  // Uses subscription default
  return null
}

// ─── CLI Spawn ──────────────────────────────────────────────────────────────

/**
 * Spawn a CLI engine process and wait for JSON result.
 *
 * @param {string} engine - 'claude-code' | 'cursor'
 * @param {Object} options
 * @param {string} options.projectPath - Working directory for the CLI
 * @param {string} options.prompt - Task prompt text
 * @param {string|null} options.systemPromptFile - Path to system prompt file (Claude Code only)
 * @param {string|null} options.model - Model override
 * @param {number} options.timeout - Hard timeout in ms
 * @param {AbortController} options.abortController - For cancellation
 * @param {function} options.onProgress - Progress callback (type, message)
 * @returns {Promise<{ result: string, usage: object, cost: number|null, sessionId: string|null, error: string|null, timedOut: boolean, isRateLimit: boolean }>}
 */
export async function spawnCliEngine(engine, {
  projectPath,
  prompt,
  systemPromptFile = null,
  model = null,
  timeout = DEFAULT_HARD_TIMEOUT_MS,
  abortController = null,
  onProgress = null,
  onEvent = null,
  taskId = null,
  attempt = 1,
  resumeSessionId = null,
  mode = null,
  allowedTools = null,
}) {
  const useStreamJson = engine === 'claude-code'
  const args = buildCliArgs(engine, { prompt, systemPromptFile, model, stream: useStreamJson, resumeSessionId, mode, allowedTools })
  const cmd = engine === 'claude-code' ? 'claude' : 'agent'

  // Set up transcript file for Claude Code
  let transcriptPath = null
  if (useStreamJson && taskId) {
    ensureCliLogsDir()
    transcriptPath = getTranscriptPath(taskId, attempt)
    // Truncate if exists (retry)
    writeFileSync(transcriptPath, '', 'utf8')
  }

  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let streamBuffer = ''
    let lastDataTime = Date.now()
    let lastAssistantText = ''
    let stallWarnTimer = null
    let stallKillTimer = null
    let hardTimer = null
    let resolved = false

    const finish = (result) => {
      if (resolved) return
      resolved = true
      clearTimeout(stallWarnTimer)
      clearTimeout(stallKillTimer)
      clearTimeout(hardTimer)
      resolve(result)
    }

    const child = spawn(cmd, args, {
      cwd: projectPath,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    })

    // Handle abort
    if (abortController) {
      const onAbort = () => {
        child.kill('SIGTERM')
        setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
        finish({ result: '', usage: {}, cost: null, sessionId: null, error: 'Aborted', timedOut: false, isRateLimit: false })
      }
      if (abortController.signal.aborted) {
        child.kill('SIGTERM')
        finish({ result: '', usage: {}, cost: null, sessionId: null, error: 'Aborted', timedOut: false, isRateLimit: false })
        return
      }
      abortController.signal.addEventListener('abort', onAbort, { once: true })
    }

    // Hard timeout
    hardTimer = setTimeout(() => {
      if (onProgress) onProgress('warning', 'Engine timed out — checking for partial work...')
      child.kill('SIGTERM')
      setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
      // Don't finish yet — let the 'close' handler parse whatever we got
    }, timeout)

    // Stall detection — reset on any stdout/stderr data
    // Claude Code in -p mode buffers ALL stdout until completion, so stall
    // detection uses stderr (which may have progress) + a much longer window.
    // Cursor streams normally so standard stall detection works.
    const isCliEngine = true  // Both Claude Code and Cursor buffer stdout in -p mode
    const effectiveStallWarnMs = isCliEngine ? timeout - 60_000 : STALL_WARN_MS  // warn 1 min before hard timeout
    const effectiveStallKillMs = isCliEngine ? timeout + 1 : STALL_KILL_MS       // never kill before hard timeout for CC

    const resetStallTimers = () => {
      lastDataTime = Date.now()
      clearTimeout(stallWarnTimer)
      clearTimeout(stallKillTimer)
      if (!isCliEngine) {
        // Only set stall-kill for non-Claude-Code engines
        stallWarnTimer = setTimeout(() => {
          if (onProgress) onProgress('warning', 'No output for 90s — engine may be stalled...')
        }, effectiveStallWarnMs)
        stallKillTimer = setTimeout(() => {
          if (onProgress) onProgress('warning', 'Engine stalled (180s no output) — killing process...')
          child.kill('SIGTERM')
          setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
        }, effectiveStallKillMs)
      }
    }

    resetStallTimers()

    child.stdout.on('data', (data) => {
      const chunk = data.toString()
      stdout += chunk
      resetStallTimers()

      if (useStreamJson) {
        // Parse stream-json: one JSON object per line
        streamBuffer += chunk
        const lines = streamBuffer.split('\n')
        streamBuffer = lines.pop() // keep incomplete last line

        for (const line of lines) {
          if (!line.trim()) continue
          try {
            const event = JSON.parse(line)

            // Write to transcript file
            if (transcriptPath) {
              appendFileSync(transcriptPath, line + '\n')
            }

            // Fire event callback (for live UI updates)
            if (onEvent) onEvent(event)

            // Track assistant text for result extraction
            if (event.type === 'assistant' && event.message?.content) {
              for (const block of event.message.content) {
                if (block.type === 'text' && block.text) {
                  lastAssistantText = block.text
                }
              }
            }

            // Extract tool use info for progress updates
            if (event.type === 'assistant' && event.message?.content) {
              for (const block of event.message.content) {
                if (block.type === 'tool_use' && onProgress) {
                  const toolName = block.name || 'tool'
                  const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
                  onProgress('tool', `${toolName}: ${String(input).slice(0, 80)}`)
                }
              }
            }

            // Rate limit events
            if (event.type === 'rate_limit_event') {
              if (transcriptPath) appendFileSync(transcriptPath, line + '\n')
            }
          } catch {
            // Not valid JSON — skip (may be a partial line or non-JSON output)
          }
        }
      }
    })

    child.stderr.on('data', (data) => {
      stderr += data.toString()
      resetStallTimers()
    })

    child.on('error', (err) => {
      finish({
        result: '',
        usage: {},
        cost: null,
        sessionId: null,
        error: `Failed to spawn ${cmd}: ${err.message}`,
        timedOut: false,
        isRateLimit: false,
      })
    })

    child.on('close', (code) => {
      const wasTimeout = Date.now() - lastDataTime >= STALL_KILL_MS - 1000 ||
                          (hardTimer === null) // hardTimer was already cleared by timeout

      // Flush remaining stream buffer
      if (useStreamJson && streamBuffer.trim()) {
        try {
          const event = JSON.parse(streamBuffer)
          if (transcriptPath) appendFileSync(transcriptPath, streamBuffer.trim() + '\n')
          if (onEvent) onEvent(event)
        } catch { /* incomplete */ }
      }

      // Parse output — stream-json has a 'result' event at the end
      let parsed
      if (useStreamJson) {
        parsed = parseStreamJsonResult(stdout, lastAssistantText)
      } else {
        parsed = parseCliOutput(engine, stdout)
      }
      const timedOut = wasTimeout && !parsed.result

      // Check for rate limit
      const isRateLimit = detectRateLimit(parsed)

      // Check for auth errors
      const authError = detectAuthError(engine, parsed, stderr)

      // Build transcript summary for DB storage
      const transcriptSummary = transcriptPath ? (() => {
        try {
          const events = readTranscript(taskId, attempt)
          return buildTranscriptSummary(events)
        } catch { return null }
      })() : null

      finish({
        result: parsed.result || '',
        usage: parsed.usage || {},
        cost: parsed.cost ?? null,
        sessionId: parsed.sessionId || null,
        error: authError || parsed.error || (code !== 0 && !parsed.result ? `CLI exited with code ${code}` : null),
        timedOut,
        isRateLimit,
        transcriptSummary,
      })
    })
  })
}

// ─── Project Chat — SSE-oriented spawn ──────────────────────────────────────

/**
 * Spawn Claude CLI for Project Chat.
 * Supports two response modes:
 *   - 'streaming' (default): uses --output-format stream-json, streams NDJL events via onEvent callback
 *   - 'structured': uses --output-format json + --json-schema, waits for full response with validated JSON
 *
 * @param {Object} options
 * @param {string} options.projectPath - Working directory (project.path)
 * @param {string} options.prompt - User message (or context-prefixed message)
 * @param {string|null} options.systemPromptFile - Path to system prompt temp file (turn 1 only)
 * @param {string|null} options.jsonSchema - JSON schema as string (structured mode only)
 * @param {string|null} options.model - Model override
 * @param {string|null} options.resumeSessionId - Claude CLI session ID for --resume
 * @param {string|null} options.allowedTools - Comma-separated tool list
 * @param {'streaming'|'structured'} options.responseMode - Controls output format and streaming behaviour
 * @param {function} options.onEvent - Called for each parsed NDJL event (streaming mode only)
 * @param {number} options.timeout - Hard timeout in ms
 * @param {AbortController} options.abortController - For cancellation
 * @returns {Promise<{ result: string, structuredOutput: object|null, usage: object, cost: number|null, sessionId: string|null, error: string|null, timedOut: boolean }>}
 */
export function spawnCliChatStream({
  projectPath,
  prompt,
  systemPromptFile = null,
  systemPrompt = null,
  jsonSchema = null,
  model = null,
  resumeSessionId = null,
  allowedTools = null,
  disallowedTools = 'Write,Edit',
  responseMode = 'streaming',
  onEvent = null,
  timeout = DEFAULT_HARD_TIMEOUT_MS,
  abortController = null,
}) {
  const isStructured = responseMode === 'structured'
  const args = buildCliArgs('claude-code', {
    prompt,
    systemPromptFile,
    systemPrompt,
    model,
    stream: !isStructured,
    resumeSessionId,
    mode: null,
    allowedTools: allowedTools || 'Read,Bash(find *),Bash(cat *),Bash(grep *),Bash(ls *)',
    jsonSchema: isStructured ? jsonSchema : null,
    disallowedTools,
  })

  console.log(`[spawnCliChatStream] cwd=${projectPath}, mode=${responseMode}, args=`, args.map((a, i) => a.length > 100 ? `[${i}] (${a.length} chars)` : `[${i}] ${a}`))

  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let streamBuffer = ''
    let lastAssistantText = ''
    let hardTimer = null
    let resolved = false

    const finish = (result) => {
      if (resolved) return
      resolved = true
      clearTimeout(hardTimer)
      resolve(result)
    }

    const child = spawn('claude', args, {
      cwd: projectPath,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    })

    // Abort handling
    if (abortController) {
      const onAbort = () => {
        child.kill('SIGTERM')
        setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
        finish({ result: '', structuredOutput: null, usage: {}, cost: null, sessionId: null, error: 'Aborted', timedOut: false })
      }
      if (abortController.signal.aborted) {
        child.kill('SIGTERM')
        finish({ result: '', structuredOutput: null, usage: {}, cost: null, sessionId: null, error: 'Aborted', timedOut: false })
        return
      }
      abortController.signal.addEventListener('abort', onAbort, { once: true })
    }

    // Hard timeout
    hardTimer = setTimeout(() => {
      child.kill('SIGTERM')
      setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
    }, timeout)

    // Stream NDJL events from stdout (streaming mode) or collect stdout (structured mode)
    child.stdout.on('data', (data) => {
      const chunk = data.toString()
      stdout += chunk

      if (!isStructured) {
        streamBuffer += chunk
        const lines = streamBuffer.split('\n')
        streamBuffer = lines.pop()

        for (const line of lines) {
          if (!line.trim()) continue
          try {
            const event = JSON.parse(line)
            if (onEvent) onEvent(event)

            // Track assistant text for final result
            if (event.type === 'assistant' && event.message?.content) {
              for (const block of event.message.content) {
                if (block.type === 'text' && block.text) {
                  lastAssistantText = block.text
                }
              }
            }
          } catch { /* partial or non-JSON line */ }
        }
      }
    })

    // Capture stderr for debugging
    child.stderr.on('data', (data) => {
      stderr += data.toString()
    })

    child.on('error', (err) => {
      finish({ result: '', structuredOutput: null, usage: {}, cost: null, sessionId: null, error: `Failed to spawn claude: ${err.message}`, timedOut: false })
    })

    child.on('close', (code) => {
      // Flush remaining stream buffer (streaming mode)
      if (!isStructured && streamBuffer.trim()) {
        try {
          const event = JSON.parse(streamBuffer)
          if (onEvent) onEvent(event)
        } catch { /* incomplete */ }
      }

      // Parse result based on response mode
      if (isStructured) {
        // Structured mode: --output-format json produces a single JSON object
        const parsed = parseCliJsonResult(stdout)
        const timedOut = hardTimer === null && !parsed.result && !parsed.structuredOutput
        const stderrHint = stderr.trim() ? ` (stderr: ${stderr.trim().slice(0, 200)})` : ''

        finish({
          result: parsed.result || '',
          structuredOutput: parsed.structuredOutput || null,
          usage: parsed.usage || {},
          cost: parsed.cost ?? null,
          sessionId: parsed.sessionId || null,
          error: parsed.error || (code !== 0 && !parsed.result ? `CLI exited with code ${code}${stderrHint}` : null),
          timedOut,
        })
      } else {
        // Streaming mode: parse the NDJL stream for the final result event
        const parsed = parseStreamJsonResult(stdout, lastAssistantText)
        const timedOut = hardTimer === null && !parsed.result
        const stderrHint = stderr.trim() ? ` (stderr: ${stderr.trim().slice(0, 200)})` : ''

        finish({
          result: parsed.result || '',
          structuredOutput: null,
          usage: parsed.usage || {},
          cost: parsed.cost ?? null,
          sessionId: parsed.sessionId || null,
          error: parsed.error || (code !== 0 && !parsed.result ? `CLI exited with code ${code}${stderrHint}` : null),
          timedOut,
        })
      }
    })
  })
}

/** Parse --output-format json output (single JSON object with result, structured_output, session_id, etc.) */
function parseCliJsonResult(stdout) {
  try {
    const json = JSON.parse(stdout.trim())
    return {
      result: json.result || '',
      structuredOutput: json.structured_output || null,
      usage: normalizeClaudeCodeUsage(json.usage || {}),
      cost: json.total_cost_usd ?? null,
      sessionId: json.session_id || null,
      error: json.is_error ? (json.result || 'Unknown error') : null,
    }
  } catch {
    return { result: stdout.trim(), structuredOutput: null, usage: {}, cost: null, sessionId: null, error: null }
  }
}

// ─── CLI Argument Building ──────────────────────────────────────────────────

function buildCliArgs(engine, { prompt, systemPromptFile, systemPrompt = null, model, stream = false, resumeSessionId = null, mode = null, allowedTools = null, jsonSchema = null, disallowedTools = null }) {
  if (engine === 'claude-code') {
    const format = stream ? 'stream-json' : 'json'
    const tools = allowedTools || 'Read,Write,Edit,Bash'
    const args = ['-p', prompt, '--allowedTools', tools, '--output-format', format]
    if (mode) args.push('--mode', mode)
    if (stream) args.push('--verbose')
    if (resumeSessionId) args.push('--resume', resumeSessionId)
    // Strip mutating tools from Project Chat (comma-separated list per Claude Code CLI)
    if (disallowedTools) args.push('--disallowedTools', disallowedTools)
    // Inject system prompt: prefer inline string, fall back to file
    if (!resumeSessionId) {
      if (systemPrompt) {
        args.push('--append-system-prompt', systemPrompt)
      } else if (systemPromptFile) {
        args.push('--append-system-prompt-file', systemPromptFile)
      }
    }
    // --json-schema requires inline JSON string AND --output-format json (not stream-json)
    if (jsonSchema && !stream) args.push('--json-schema', jsonSchema)
    if (model && model !== 'subscription-default') args.push('--model', model)
    return args
  }

  if (engine === 'cursor') {
    const args = ['-p', '-f', '--output-format', 'json']
    if (model && model !== 'subscription-default') args.push('--model', model)
    args.push(prompt)
    return args
  }

  throw new Error(`Unknown CLI engine: ${engine}`)
}

// ─── Output Parsing ─────────────────────────────────────────────────────────

/**
 * Parse stream-json output from Claude Code.
 * Looks for the final 'result' event in the stream.
 */
function parseStreamJsonResult(stdout, lastAssistantText) {
  try {
    // Find the last result event
    const lines = stdout.split('\n').filter(l => l.trim())
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const event = JSON.parse(lines[i])
        if (event.type === 'result') {
          return {
            result: event.result || lastAssistantText || '',
            usage: normalizeClaudeCodeUsage(event.usage || {}),
            cost: event.total_cost_usd ?? null,
            sessionId: event.session_id || null,
            error: event.is_error ? (event.result || 'Unknown error') : null,
            durationMs: event.duration_ms || null,
            modelUsage: event.modelUsage || null,
          }
        }
      } catch { /* not JSON */ }
    }
    // No result event found — use last assistant text
    return { result: lastAssistantText || '', usage: {}, cost: null, sessionId: null, error: null }
  } catch {
    return { result: lastAssistantText || stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
  }
}

/**
 * Parse CLI JSON output into a normalized result object.
 * Both CLIs output JSON, but with different schemas.
 */
function parseCliOutput(engine, stdout) {
  try {
    // Try to find the last valid JSON object in stdout
    // (CLIs may output progress text before the final JSON)
    const jsonMatch = findLastJson(stdout)
    if (!jsonMatch) {
      return { result: stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
    }

    const json = JSON.parse(jsonMatch)

    if (engine === 'claude-code') {
      return {
        result: json.result || '',
        usage: normalizeClaudeCodeUsage(json.usage || {}),
        cost: json.total_cost_usd ?? null,
        sessionId: json.session_id || null,
        error: json.is_error ? (json.result || 'Unknown error') : null,
        durationMs: json.duration_ms || null,
        modelUsage: json.modelUsage || null,
      }
    }

    if (engine === 'cursor') {
      return {
        result: json.result || '',
        usage: normalizeCursorUsage(json.usage || {}),
        cost: null,  // Cursor doesn't return cost — must calculate
        sessionId: json.session_id || null,
        error: json.is_error ? (json.result || 'Unknown error') : null,
        durationMs: json.duration_ms || null,
      }
    }

    return { result: json.result || stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
  } catch {
    return { result: stdout.trim(), usage: {}, cost: null, sessionId: null, error: null }
  }
}

/**
 * Find the last complete JSON object in a string.
 * Handles cases where CLIs output text before JSON.
 */
function findLastJson(text) {
  // Look for the last { ... } block
  let depth = 0
  let end = -1
  let start = -1

  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === '}') {
      if (end === -1) end = i
      depth++
    } else if (text[i] === '{') {
      depth--
      if (depth === 0) {
        start = i
        break
      }
    }
  }

  if (start !== -1 && end !== -1) {
    return text.slice(start, end + 1)
  }
  return null
}

/**
 * Normalize Claude Code usage to common format.
 * tokens_input = input_tokens + cache_read_input_tokens (total tokens processed)
 * tokens_output = output_tokens
 */
function normalizeClaudeCodeUsage(usage) {
  return {
    tokens_input: (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0),
    tokens_output: usage.output_tokens || 0,
    cache_creation: usage.cache_creation_input_tokens || 0,
    cache_read: usage.cache_read_input_tokens || 0,
    raw_input: usage.input_tokens || 0,
  }
}

/**
 * Normalize Cursor usage to common format.
 * tokens_input = inputTokens + cacheReadTokens (total tokens processed)
 * tokens_output = outputTokens
 */
function normalizeCursorUsage(usage) {
  return {
    tokens_input: (usage.inputTokens || 0) + (usage.cacheReadTokens || 0),
    tokens_output: usage.outputTokens || 0,
    cache_creation: usage.cacheWriteTokens || 0,
    cache_read: usage.cacheReadTokens || 0,
    raw_input: usage.inputTokens || 0,
  }
}

// ─── Error Detection ────────────────────────────────────────────────────────

/**
 * Detect rate limit from CLI output.
 */
function detectRateLimit(parsed) {
  if (!parsed.error) return false
  const msg = parsed.error.toLowerCase()
  return msg.includes('rate limit') || msg.includes('quota') || msg.includes('429')
}

/**
 * Detect authentication errors.
 */
function detectAuthError(engine, parsed, stderr) {
  const combined = ((parsed.error || '') + ' ' + stderr).toLowerCase()

  if (engine === 'claude-code') {
    if (combined.includes('not logged in') || combined.includes('authentication') || combined.includes('unauthorized')) {
      return 'Claude Code not authenticated. Re-authenticate with: claude auth login'
    }
  }

  if (engine === 'cursor') {
    if (combined.includes('not logged in') || combined.includes('authentication') || combined.includes('unauthorized')) {
      return 'Cursor CLI not authenticated. Re-authenticate with: agent login'
    }
  }

  return null
}

// ─── Prompt File Management ─────────────────────────────────────────────────

const TASK_COMPLETE_PATTERN = /<!--\s*TASK_COMPLETE\s*-->/g
const TASK_COMPLETE_INSTRUCTION_PATTERN = /^.*(?:TASK_COMPLETE|<!--TASK_COMPLETE-->).*$/gm

/**
 * Write a system prompt file for CLI engine use.
 * Filters out TASK_COMPLETE marker instructions (CLI done signal is process exit).
 *
 * @returns {string} Path to the written file
 */
export function writeCliSystemPrompt(taskId, content) {
  const filePath = join('/tmp', `ps-system-${taskId}.txt`)

  // Filter out TASK_COMPLETE marker references
  let filtered = content
    .replace(TASK_COMPLETE_PATTERN, '')
    .replace(TASK_COMPLETE_INSTRUCTION_PATTERN, '')

  // Prepend CLI-specific preamble
  const preamble = 'When you have completed all work, simply finish your response. Do not include any completion markers or special tags.\n\n'
  filtered = preamble + filtered.trim()

  writeFileSync(filePath, filtered, 'utf8')
  return filePath
}

/**
 * Write a Cursor task.mdc rules file.
 * @returns {string} Path to the written file
 */
export function writeCursorTaskRules(projectPath, content) {
  const rulesDir = join(projectPath, '.cursor', 'rules')
  if (!existsSync(rulesDir)) mkdirSync(rulesDir, { recursive: true })

  const filePath = join(rulesDir, 'task.mdc')

  // Filter out TASK_COMPLETE marker references
  let filtered = content
    .replace(TASK_COMPLETE_PATTERN, '')
    .replace(TASK_COMPLETE_INSTRUCTION_PATTERN, '')

  const preamble = 'When you have completed all work, simply finish your response. Do not include any completion markers or special tags.\n\n'
  filtered = preamble + filtered.trim()

  writeFileSync(filePath, filtered, 'utf8')
  return filePath
}

/**
 * Clean up temp files after CLI task execution.
 */
export function cleanupCliFiles(engine, taskId, projectPath) {
  // Clean up system prompt temp file
  const systemPromptPath = join('/tmp', `ps-system-${taskId}.txt`)
  try { unlinkSync(systemPromptPath) } catch { /* already gone */ }

  // Clean up Cursor task.mdc
  if (engine === 'cursor' && projectPath) {
    const taskMdc = join(projectPath, '.cursor', 'rules', 'task.mdc')
    try { unlinkSync(taskMdc) } catch { /* already gone */ }
  }
}

/**
 * Ensure .cursor/rules/task.mdc is in .gitignore for Cursor projects.
 */
export function ensureCursorGitignore(projectPath) {
  if (!projectPath) return
  const gitignorePath = join(projectPath, '.gitignore')
  const entry = '.cursor/rules/task.mdc'

  try {
    if (existsSync(gitignorePath)) {
      const existing = readFileSyncFs(gitignorePath, 'utf8')
      if (existing.includes(entry)) return  // Already there
      appendFileSync(gitignorePath, `\n# PS CLI engine temp files\n${entry}\n`)
    } else {
      writeFileSync(gitignorePath, `# PS CLI engine temp files\n${entry}\n`)
    }
  } catch { /* best effort */ }
}

// ─── Project Test Runner ────────────────────────────────────────────────────

/**
 * Run a project's test command and return stdout/stderr.
 * Simple child_process.exec wrapper — not a full CLI engine spawn.
 *
 * @param {string} projectPath - Project directory
 * @param {string} testCommand - Test command to run (e.g., 'npm test')
 * @param {number} timeoutMs - Timeout (default 60s)
 * @returns {Promise<string>} Combined stdout + stderr output
 */
export async function runProjectTests(projectPath, testCommand, timeoutMs = TEST_TIMEOUT_MS) {
  try {
    const { stdout, stderr } = await execAsync(testCommand, {
      cwd: projectPath,
      timeout: timeoutMs,
      env: { ...process.env, CI: '1', NO_COLOR: '1' },
    })
    return (stdout || '') + (stderr ? '\nSTDERR:\n' + stderr : '')
  } catch (err) {
    // exec throws on non-zero exit — still useful output
    return (err.stdout || '') + (err.stderr ? '\nSTDERR:\n' + err.stderr : '') + `\nExit code: ${err.code || 'unknown'}`
  }
}

// ─── Git Safety ─────────────────────────────────────────────────────────────

/**
 * Check if project has uncommitted changes.
 */
export async function hasUncommittedChanges(projectPath) {
  try {
    const { stdout } = await execAsync('git status --porcelain', { cwd: projectPath })
    return stdout.trim().length > 0
  } catch {
    return false
  }
}

/**
 * Discard all uncommitted changes — restore to last commit.
 */
/**
 * Discard all changes since a baseline commit hash.
 * Falls back to heuristic commit detection if no baseline provided.
 */
export async function discardChanges(projectPath, baselineHash = null) {
  try {
    if (baselineHash) {
      // Hard reset to baseline — discards all CLI commits + working tree changes
      console.log(`[CliEngine] Resetting to baseline ${baselineHash.slice(0, 7)}`)
      await execAsync(`git reset --hard ${baselineHash}`, { cwd: projectPath })
    }

    // Discard any remaining unstaged/staged changes
    await execAsync('git checkout -- .', { cwd: projectPath })
    // Clean untracked files created by CLI
    await execAsync('git clean -fd', { cwd: projectPath })
  } catch (err) {
    console.warn(`[CliEngine] Failed to discard changes: ${err.message}`)
  }
}

/**
 * Get git diff summary for partial work detection after timeout/stall.
 */
/**
 * Get current HEAD commit hash.
 */
export async function getHeadHash(projectPath) {
  try {
    const { stdout } = await execAsync('git rev-parse HEAD', { cwd: projectPath })
    return stdout.trim()
  } catch {
    return ''
  }
}

/**
 * Find the most recent PS system/task commit hash as a baseline for reverting CLI work.
 * Walks git log looking for [system] or [task-] prefixed commits.
 */
export async function findBaselineHash(projectPath) {
  try {
    const { stdout } = await execAsync('git log --oneline -20', { cwd: projectPath })
    for (const line of stdout.trim().split('\n')) {
      if (!line.trim()) continue
      const lower = line.toLowerCase()
      if (lower.includes('[system]') || lower.includes('[task-') || lower.includes('initial scaffolding')) {
        return line.split(' ')[0]
      }
    }
    return null
  } catch {
    return null
  }
}

/**
 * Check if the CLI made any changes since a baseline commit.
 * @param {string} projectPath - Project directory
 * @param {string} baselineHash - HEAD hash from before CLI ran (optional)
 * @returns {string} Summary of changes, or empty string if none
 */
export async function getGitDiffSummary(projectPath, baselineHash = null) {
  try {
    // Check unstaged changes
    const { stdout: unstaged } = await execAsync('git diff --stat', { cwd: projectPath })
    if (unstaged.trim()) return unstaged.trim()

    // Check staged changes (git add but not committed)
    const { stdout: staged } = await execAsync('git diff --cached --stat', { cwd: projectPath })
    if (staged.trim()) return staged.trim()

    // Check for new untracked files
    const { stdout: untracked } = await execAsync('git ls-files --others --exclude-standard', { cwd: projectPath })
    if (untracked.trim()) return `Untracked files:\n${untracked.trim()}`

    // Check if HEAD moved since baseline (CLI committed via git/Bash)
    if (baselineHash) {
      const { stdout: currentHead } = await execAsync('git rev-parse HEAD', { cwd: projectPath })
      if (currentHead.trim() !== baselineHash) {
        const { stdout: diffStat } = await execAsync(`git diff --stat ${baselineHash}..HEAD`, { cwd: projectPath })
        return diffStat.trim() || `HEAD moved: ${baselineHash.slice(0, 7)} → ${currentHead.trim().slice(0, 7)}`
      }
    }

    return ''
  } catch {
    return ''
  }
}
