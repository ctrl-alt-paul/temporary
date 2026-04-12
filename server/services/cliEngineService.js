/**
 * CLI Engine Service — unified interface for spawning Claude Code and Cursor CLI
 * as execution engines for engineering tasks.
 *
 * Orchestrates engine implementations from server/engines/ and shared spawn runner.
 * Uses Node.js child_process.spawn() directly — runs server-side in the PS backend.
 * NOT the OC agent's exec tool; not subject to OpenClaw capability restrictions.
 */
import { spawn, exec as execCb } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { VALID_ENGINES } from '../constants/engines.js'
import * as claudeCodeEngine from '../engines/claudeCodeEngine.js'
import * as codexEngine from '../engines/codexEngine.js'
import * as cursorEngine from '../engines/cursorEngine.js'
import { DEFAULT_HARD_TIMEOUT_MS, STALL_WARN_MS, STALL_KILL_MS } from '../engines/spawnRunner.js'

// ─── Re-exports from extracted modules (R33) ──────────────────────────────
import { ensureCliLogsDir, getTranscriptPath, readTranscript, buildTranscriptSummary, deleteTaskTranscripts, CLI_LOGS_DIR } from './transcriptService.js'
import { ENGINE_MODELS, fetchCursorModels, CLAUDE_CODE_MODELS, CURSOR_MODELS_FALLBACK } from './modelRegistryService.js'
import { hasUncommittedChanges, discardChanges, getHeadHash, findBaselineHash, getGitDiffSummary, ensureCursorGitignore } from '../utils/git.js'
import { runProjectTests, TEST_TIMEOUT_MS } from '../utils/testRunner.js'

// @deprecated — import from transcriptService.js instead
export { ensureCliLogsDir, getTranscriptPath, readTranscript, buildTranscriptSummary, deleteTaskTranscripts, CLI_LOGS_DIR }
// @deprecated — import from modelRegistryService.js instead
export { ENGINE_MODELS, fetchCursorModels, CLAUDE_CODE_MODELS, CURSOR_MODELS_FALLBACK }
// @deprecated — import from ../utils/git.js instead
export { hasUncommittedChanges, discardChanges, getHeadHash, findBaselineHash, getGitDiffSummary, ensureCursorGitignore }
// @deprecated — import from ../utils/testRunner.js instead
export { runProjectTests, TEST_TIMEOUT_MS }

const execAsync = promisify(execCb)

// ─── Engine Registry ────────────────────────────────────────────────────────

const engines = {
  'claude-code': claudeCodeEngine,
  'codex': codexEngine,
  'cursor': cursorEngine,
}

// ─── Engine Availability Check ──────────────────────────────────────────────

/**
 * Check if a CLI engine is installed and accessible.
 * Returns { available: true } or { available: false, reason: string }
 */
export async function checkEngineAvailability(engine) {
  if (engine === 'openclaw') return { available: true }

  const cmd = engine === 'claude-code' ? 'claude' : engine === 'codex' ? 'codex' : 'agent'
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

  if (engine === 'codex') {
    // Codex authenticates via OPENAI_API_KEY env var or codex login
    if (process.env.OPENAI_API_KEY) return { authenticated: true }
    const configPath = join(homedir(), '.codex', 'config.toml')
    if (existsSync(configPath)) return { authenticated: true }
    return { authenticated: false, reason: 'Codex CLI not authenticated. Run: codex login' }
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
  if (engine === 'codex') return 'gpt-5.3-codex'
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
  const eng = engines[engine]
  if (!eng) throw new Error(`Unknown CLI engine: ${engine}`)
  const useStreamJson = engine === 'claude-code' || engine === 'codex'
  const args = eng.buildTaskArgs({ prompt, systemPromptFile, model, resumeSessionId, mode, allowedTools })
  const cmd = eng.getCommand()

  // Set up transcript file for task attempts (Claude Code streams live; Cursor writes on completion)
  let transcriptPath = null
  if (taskId) {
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
    let hardTimedOut = false
    let stalledOut = false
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
      hardTimedOut = true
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
          stalledOut = true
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
      const wasTimeout = hardTimedOut || stalledOut

      // Flush remaining stream buffer
      if (useStreamJson && streamBuffer.trim()) {
        try {
          const event = JSON.parse(streamBuffer)
          if (transcriptPath) appendFileSync(transcriptPath, streamBuffer.trim() + '\n')
          if (onEvent) onEvent(event)
        } catch { /* incomplete */ }
      }

      // Parse output using engine-specific parser
      let parsed
      if (engine === 'codex') {
        parsed = codexEngine.parseStreamResult(stdout, lastAssistantText)
      } else if (useStreamJson) {
        parsed = claudeCodeEngine.parseStreamResult(stdout, lastAssistantText)
      } else if (engine === 'cursor') {
        parsed = cursorEngine.parseResult(stdout)
        // Write synthetic transcript so CliSessionDialog can render Cursor attempts
        if (transcriptPath) {
          const syntheticEvents = cursorEngine.buildSyntheticTranscript(parsed, model)
          for (const evt of syntheticEvents) {
            appendFileSync(transcriptPath, JSON.stringify(evt) + '\n')
          }
        }
      } else {
        parsed = claudeCodeEngine.parseStreamResult(stdout, lastAssistantText)
      }
      const timedOut = wasTimeout && !parsed.result

      // Check for rate limit
      const isRateLimit = eng.detectRateLimit ? eng.detectRateLimit(parsed) : false

      // Check for auth errors
      const authError = eng.detectAuthError ? eng.detectAuthError(parsed, stderr) : null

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
  engine = 'claude-code',
  onEvent = null,
  timeout = DEFAULT_HARD_TIMEOUT_MS,
  abortController = null,
}) {
  const isStructured = responseMode === 'structured'
  const engineModule = ENGINES[engine] || claudeCodeEngine
  const cmd = engineModule.getCommand?.() || 'claude'

  // Each engine builds its own args. Claude Code has the richest set;
  // Codex and Cursor use their own buildChatArgs with the subset they support.
  const args = (engineModule.buildChatArgs || claudeCodeEngine.buildChatArgs).call(null, {
    prompt,
    systemPromptFile,
    systemPrompt,
    model,
    resumeSessionId,
    allowedTools,
    disallowedTools,
    jsonSchema,
    responseMode,
  })

  console.log(`[spawnCliChatStream] engine=${engine}, cwd=${projectPath}, mode=${responseMode}, args=`, args.map((a, i) => a.length > 100 ? `[${i}] (${a.length} chars)` : `[${i}] ${a}`))

  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let streamBuffer = ''
    let lastAssistantText = ''
    let hardTimer = null
    let hardTimedOut = false
    let resolved = false

    const finish = (result) => {
      if (resolved) return
      resolved = true
      clearTimeout(hardTimer)
      resolve(result)
    }

    const child = spawn(cmd, args, {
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
      hardTimedOut = true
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
        const parsed = claudeCodeEngine.parseJsonResult(stdout)
        const timedOut = hardTimedOut && !parsed.result && !parsed.structuredOutput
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
        const parsed = claudeCodeEngine.parseStreamResult(stdout, lastAssistantText)
        const timedOut = hardTimedOut && !parsed.result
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

// ─── Engine-delegated parsing and detection are now in server/engines/ ──────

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
 * Delegates to engine-specific cleanup.
 */
export function cleanupCliFiles(engine, taskId, projectPath) {
  const eng = engines[engine]
  if (eng?.cleanup) {
    eng.cleanup(taskId, projectPath)
  }
}
