/**
 * Dex HQ Chat SSE route — handles CLI engine streaming for Dex HQ.
 * When the Dex HQ chat engine is set to a CLI engine (claude-code/codex/cursor),
 * messages stream via SSE through this route. OC Gateway chat goes through
 * the existing WebSocket path (GatewayService → chat.send).
 *
 * Mirrors server/routes/projectChat.js stream endpoint with Dex-specific
 * context injection (persona prompt, global/project memory, session summary).
 *
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.3, docs/dex/10g-chat-core.md §2
 * @module server/routes/dexChat
 */
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { spawnCliChatStream } from '../services/cliEngineService.js'
import * as sessionService from '../services/dex/sessionService.js'
import * as settingsService from '../services/dex/settingsService.js'
import * as memoryService from '../services/dex/memoryService.js'
import * as readTools from '../services/dex/readTools.js'

/**
 * Build context prefix for first turn or after a gap.
 * Injects persona prompt, memory, session summary, and recent activity.
 */
function buildContextPrefix(session, projectId) {
  const parts = []

  // Persona prompt
  const persona = settingsService.get('persona_prompt', null)
  if (persona) parts.push(persona)

  // Global memory
  const globalNotes = memoryService.listGlobalNotes({ limit: 5 })
  if (globalNotes.length > 0) {
    parts.push('--- Global Memory ---')
    parts.push(globalNotes.map(n => n.body).join('\n\n'))
  }

  // Project memory (if scoped)
  if (projectId) {
    const projectNotes = memoryService.listProjectNotes({ project_id: projectId, limit: 5 })
    if (projectNotes.length > 0) {
      parts.push('--- Project Memory ---')
      parts.push(projectNotes.map(n => n.body).join('\n\n'))
    }
  }

  // Session summary
  if (session?.summary) {
    parts.push('--- Session Summary ---')
    parts.push(session.summary)
  }

  // Recent activity (last 24h condensed)
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const activity = readTools.readActivity({ since, limit: 20 })
    if (activity.length > 0) {
      parts.push('--- Recent Activity (last 24h) ---')
      const summaryLines = activity.slice(0, 10).map(a =>
        `${a.actor}: ${a.tool_name} ${a.entity_type || ''} ${a.ok ? '✓' : '✗'}`
      )
      parts.push(summaryLines.join('\n'))
    }
  } catch { /* non-critical */ }

  return parts.join('\n\n')
}

/** Set up SSE response headers. */
function setupSseResponse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
}

/** SSE heartbeat to keep connection alive. */
function startSseHeartbeat(res) {
  const id = setInterval(() => {
    try { res.write(': heartbeat\n\n') } catch { clearInterval(id) }
  }, 15_000)
  return () => clearInterval(id)
}

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  router.post('/api/dex/chat/stream', async (req, res) => {
    const { sessionId, message, engine, model } = req.body || {}
    if (!sessionId || !message) return res.json(400, { error: 'sessionId and message required' })

    const session = sessionService.getSession(sessionId)
    if (!session) return res.json(404, { error: 'session_not_found' })

    // Resolve project path
    const projectId = session.project_id
    let projectPath = null
    if (projectId) {
      try {
        const proj = readTools.readProject(projectId)
        projectPath = proj?.path?.replace(/^~/, homedir()) || null
      } catch { /* no project path */ }
    }
    if (!projectPath) {
      // Global session — use configured global path or PS codebase
      const globalPath = settingsService.get('dex_global_project_path', null)
      projectPath = globalPath
        ? globalPath.replace(/^~/, homedir())
        : `${homedir()}/.openclaw/workspace/projects/mission-control`
    }

    // Auto-scaffold if project path doesn't exist (e.g. project sent back to spec)
    if (!existsSync(projectPath) && projectId) {
      try {
        const { scaffoldProject } = await import('../services/projectService.js')
        const result = scaffoldProject(projectId)
        console.log(`[DexChat] Auto-scaffolded project ${projectId}:`, result.scaffolded)
        // Re-resolve path after scaffolding
        const proj = readTools.readProject(projectId)
        projectPath = proj?.path?.replace(/^~/, homedir()) || projectPath
        sessionService.addMessage(sessionId, { role: 'system', body: `Auto-scaffolded project: ${result.scaffolded.join(', ')}` })
      } catch (err) {
        console.error(`[DexChat] Auto-scaffold failed for ${projectId}:`, err.message)
      }
    }

    // Final check — if still missing, error
    if (!existsSync(projectPath)) {
      const errorMsg = `Project path does not exist: ${projectPath}. Set a valid path in project settings.`
      sessionService.addMessage(sessionId, { role: 'ceo', body: message.trim() })
      sessionService.addMessage(sessionId, { role: 'dex', body: `Error: ${errorMsg}` })
      return res.json(400, { error: errorMsg })
    }

    const chatEngine = engine || session.engine || settingsService.get('dex_chat_engine', 'claude-code')
    const chatModel = model || session.model || settingsService.get('dex_chat_model', null)
    const cliSessionId = session.cli_session_id || null

    // Determine context injection
    let fullPrompt = message.trim()
    if (!cliSessionId) {
      // First turn — inject full context
      const ctx = buildContextPrefix(session, projectId)
      if (ctx) fullPrompt = ctx + '\n\n---\n\nCEO:\n' + fullPrompt
    }

    // Store CEO message
    sessionService.addMessage(sessionId, { role: 'ceo', body: message.trim() })

    // SSE setup
    setupSseResponse(res)
    const abortController = new AbortController()
    req.on('close', () => abortController.abort())
    const stopHeartbeat = startSseHeartbeat(res)

    let lastText = ''
    try {
      const result = await spawnCliChatStream({
        projectPath,
        prompt: fullPrompt,
        model: chatModel,
        resumeSessionId: cliSessionId,
        responseMode: 'streaming',
        engine: chatEngine,
        onEvent: (event) => {
          if (event.type === 'assistant' && event.message?.content) {
            for (const block of event.message.content) {
              if (block.type === 'text' && block.text) {
                lastText = block.text
                res.write(`data: ${JSON.stringify({ type: 'text', text: block.text })}\n\n`)
              } else if (block.type === 'tool_use') {
                const toolName = block.name || 'tool'
                const input = typeof block.input === 'object'
                  ? (block.input.command || block.input.file_path || block.input.path || '')
                  : ''
                res.write(`data: ${JSON.stringify({ type: 'tool', tool: toolName, input: String(input).slice(0, 100) })}\n\n`)
              }
            }
          }
        },
        timeout: 600_000,
        abortController,
      })

      stopHeartbeat()

      if (result.error) {
        res.write(`data: ${JSON.stringify({ type: 'error', message: result.error })}\n\n`)
        res.end()
        return
      }

      // Store CLI session ID for resume
      if (result.sessionId) {
        sessionService.updateSession(sessionId, { cli_session_id: result.sessionId })
      }

      // Store Dex response
      const replyText = result.result || lastText || ''
      if (replyText) {
        sessionService.addMessage(sessionId, {
          role: 'dex',
          body: replyText,
          meta_json: JSON.stringify({
            cost: result.cost,
            usage: result.usage,
            engine: chatEngine,
            model: chatModel,
          }),
        })
      }

      res.write(`data: ${JSON.stringify({
        type: 'done',
        cost: result.cost,
        usage: result.usage,
        sessionId: result.sessionId,
      })}\n\n`)
      res.end()
    } catch (err) {
      stopHeartbeat()
      if (err.name !== 'AbortError') {
        res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`)
      }
      res.end()
    }
  })
}
