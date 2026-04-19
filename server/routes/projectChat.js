/**
 * Project Chat routes — messages, sessions, canvas, briefs, streaming, analysis.
 * Largest route file (~350 lines) due to the SSE stream handler.
 * @module server/routes/projectChat
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import * as projectChat from '../services/projectChatService.js'
import { parseProjectChatExtractions } from '../services/projectChatExtractor.js'
import * as projects from '../services/projectService.js'
import { spawnCliChatStream } from '../services/cliEngineService.js'
import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'
import * as chatSettings from '../services/chatSettingsService.js'
import { getDb } from '../db/sqlite.js'
import { SERVER_DIR } from '../config.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Get messages + canvas state
  router.get('/api/project-chat/:id', (req, res) => {
    try {
      const sessionId = req.query.sessionId || null
      const sessionType = req.query.sessionType || 'chat'
      const data = projectChat.getProjectChatData(req.params.id, sessionId, sessionType)
      res.json(200, data)
    } catch (err) {
      res.json(404, { error: err.message })
    }
  })

  // Store a message
  router.post('/api/project-chat/:id/messages', (req, res) => {
    if (!req.body.content?.trim()) return res.json(400, { error: 'content is required' })
    const role = req.body.role || 'user'
    if (!['user', 'assistant'].includes(role)) return res.json(400, { error: 'role must be user or assistant' })
    const msg = projectChat.addMessage(req.params.id, role, req.body.content.trim(), req.body.meta || null, req.body.sessionId || null)
    res.json(200, { message: msg })
  })

  // List sessions
  router.get('/api/project-chat/:id/sessions', (req, res) => {
    res.json(200, { sessions: projectChat.listSessions(req.params.id) })
  })

  // Create session
  router.post('/api/project-chat/:id/sessions', (req, res) => {
    const session = projectChat.createSession(req.params.id, {
      title: req.body.title || null,
      modelUsed: req.body.modelUsed || null,
    })
    res.json(200, { session })
  })

  // Update session
  router.patch('/api/project-chat/:id/sessions/:sid', (req, res) => {
    try {
      const session = projectChat.updateSession(req.params.sid, req.body)
      res.json(200, { session })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Delete session
  router.delete('/api/project-chat/:id/sessions/:sid', (req, res) => {
    try {
      projectChat.deleteSession(req.params.sid)
      res.json(200, { ok: true })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get session history
  router.get('/api/project-chat/:id/sessions/:sid/messages', (req, res) => {
    const messages = projectChat.getSessionHistory(req.params.id, req.params.sid)
    const session = projectChat.getSession(req.params.sid)
    res.json(200, { messages, session })
  })

  // Ensure active session
  router.post('/api/project-chat/:id/ensure-session', (req, res) => {
    const { sessionType, taskId, title, reviewType } = req.body || {}
    const session = projectChat.ensureActiveSession(req.params.id, {
      sessionType: sessionType || 'chat',
      taskId: taskId || null,
      title: title || null,
      reviewType: reviewType || null,
    })
    res.json(200, { session })
  })

  // Clear needs_assessment flag
  router.post('/api/project-chat/:id/clear-assessment', (req, res) => {
    projectChat.clearNeedsAssessment(req.params.id)
    res.json(200, { ok: true })
  })

  // Get prompt state. Accepts optional ?sessionId= so the preview reflects
  // proposal context when the session was opened from an approved proposal.
  router.get('/api/project-chat/:id/prompt-state', (req, res) => {
    try {
      const sessionId = req.query.sessionId || null
      const state = projectChat.getPromptState(req.params.id, sessionId)
      res.json(200, state)
    } catch (err) {
      res.json(404, { error: err.message })
    }
  })

  // Parse extractions from assistant response
  router.post('/api/project-chat/parse-extractions', (req, res) => {
    if (!req.body.content) return res.json(400, { error: 'content is required' })
    const result = parseProjectChatExtractions(req.body.content, req.body.sourceMessageId || null)
    res.json(200, result)
  })

  // Add canvas item
  router.post('/api/project-chat/:id/canvas', (req, res) => {
    if (!req.body.section || !req.body.content?.trim()) return res.json(400, { error: 'section and content are required' })
    try {
      const item = projectChat.addCanvasItem(req.params.id, {
        section: req.body.section,
        content: req.body.content.trim(),
        sourceMessageId: req.body.sourceMessageId,
      })
      res.json(201, { item })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Update canvas item
  router.patch('/api/project-chat/:id/canvas/:itemId', (req, res) => {
    const item = projectChat.updateCanvasItem(req.params.itemId, req.body)
    if (!item) return res.json(404, { error: 'Canvas item not found' })
    res.json(200, { item })
  })

  // Delete canvas item
  router.delete('/api/project-chat/:id/canvas/:itemId', (req, res) => {
    projectChat.deleteCanvasItem(req.params.itemId)
    res.json(200, { ok: true })
  })

  // Apply selected canvas items
  router.post('/api/project-chat/:id/apply', (req, res) => {
    if (!Array.isArray(req.body.itemIds) || req.body.itemIds.length === 0) {
      return res.json(400, { error: 'itemIds array is required' })
    }
    try {
      const result = projectChat.applyCanvasItems(req.params.id, req.body.itemIds)
      res.json(200, { result })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get all brief versions
  router.get('/api/project-chat/:id/briefs', (req, res) => {
    try {
      const briefs = projectChat.getBriefVersions(req.params.id)
      res.json(200, { briefs })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // Create a brief version manually
  router.post('/api/project-chat/:id/briefs', (req, res) => {
    if (!req.body.contentJson) return res.json(400, { error: 'contentJson is required' })
    try {
      const brief = projectChat.createBriefVersion(req.params.id, {
        contentJson: req.body.contentJson,
        changesFromPrevious: req.body.changesFromPrevious || null,
      })
      res.json(200, { brief })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Run code analysis
  router.post('/api/project-chat/:id/analyse', async (req, res) => {
    if (!req.body.query?.trim()) return res.json(400, { error: 'query is required' })
    try {
      const result = await projectChat.analyseProject(req.params.id, {
        query: req.body.query,
        scope: req.body.scope || null,
      })
      res.json(200, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get/set chat model
  router.get('/api/project-chat/:id/chat-model', (req, res) => {
    res.json(200, projectChat.getChatModel(req.params.id))
  })

  router.put('/api/project-chat/:id/chat-model', (req, res) => {
    res.json(200, projectChat.setChatModel(req.params.id, req.body.chat_model))
  })

  router.get('/api/project-chat/:id/review-model', (req, res) => {
    res.json(200, projectChat.getReviewModel(req.params.id))
  })

  router.put('/api/project-chat/:id/review-model', (req, res) => {
    res.json(200, projectChat.setReviewModel(req.params.id, req.body.review_model))
  })

  router.get('/api/project-chat/:id/chat-engine', (req, res) => {
    res.json(200, projectChat.getChatEngine(req.params.id))
  })

  router.put('/api/project-chat/:id/chat-engine', (req, res) => {
    res.json(200, projectChat.setChatEngine(req.params.id, req.body.chat_engine))
  })

  router.get('/api/project-chat/:id/review-engine', (req, res) => {
    res.json(200, projectChat.getReviewEngine(req.params.id))
  })

  router.put('/api/project-chat/:id/review-engine', (req, res) => {
    res.json(200, projectChat.setReviewEngine(req.params.id, req.body.review_engine))
  })

  // Sync project context (manual refresh)
  router.get('/api/project-chat/:id/sync-context', (req, res) => {
    try {
      const context = projectChat.getProjectContextRefresh(req.params.id)
      res.json(200, { context })
    } catch (err) {
      res.json(404, { error: err.message })
    }
  })

  // Post-apply context (auto-sync after canvas apply)
  router.get('/api/project-chat/:id/post-apply-context', (req, res) => {
    try {
      const context = projectChat.getPostApplyContext(req.params.id)
      res.json(200, { context })
    } catch (err) {
      res.json(404, { error: err.message })
    }
  })

  // SSE stream — send message via Claude CLI
  router.post('/api/project-chat/:id/stream', async (req, res) => {
    const projectId = req.params.id
    if (!req.body.message?.trim()) return res.json(400, { error: 'message is required' })

    const project = projects.getProject(projectId)
    if (!project) return res.json(404, { error: 'Project not found' })
    if (!project.path) return res.json(400, { error: 'No codebase path set for this project.' })

    const resolvedProjectPath = project.path.replace(/^~/, homedir())

    // Resolve session and CLI session ID for --resume
    const sessionId = req.body.sessionId || null
    let cliSessionId = null
    if (sessionId) {
      const session = projectChat.getSession(sessionId)
      if (session) cliSessionId = session.cli_session_id || null
    }

    const responseMode = req.body.responseMode === 'structured' ? 'structured' : 'streaming'

    // Resolve session type and model
    const currentSession = sessionId ? projectChat.getSession(sessionId) : null
    const sessionType = currentSession?.session_type || 'chat'
    const isReviewSession = sessionType === 'review_project' || sessionType === 'review_task'

    // CLI sessions use Claude Code — only Anthropic models. Let Claude Code
    // use its own default when no explicit CLI model is configured.
    const chatModel = req.body.model
      || (isReviewSession ? project.review_model : null)
      || project.chat_model || null

    // Always build system prompt — prepend to message instead of --append-system-prompt.
    // This ensures context survives --resume (where --append-system-prompt is dropped).
    let systemPromptContent = null
    if (isReviewSession) {
      const { systemPrompt } = projectChat.getReviewPromptState(projectId, {
        sessionType,
        taskId: currentSession?.task_id || null,
        reviewType: currentSession?.review_type || 'full',
      })
      systemPromptContent = systemPrompt
    } else {
      // Pass sessionId so getPromptState can inject proposal context when
      // the session was opened from an approved proposal (slice 05.6).
      const { systemPrompt } = projectChat.getPromptState(projectId, sessionId)
      systemPromptContent = systemPrompt
    }

    // Determine injection level: full context on first turn / after gap, lighter on continuation
    const surfaceType = isReviewSession ? 'project' : 'project'
    const settings = chatSettings.getSettings(surfaceType, projectId)
    let contextPrefix = ''
    let contextRule = 2  // default: continuation (gap line only)
    if (!cliSessionId) {
      // First turn — full system prompt
      contextPrefix = systemPromptContent
      contextRule = 1
      console.log(`[ProjectChat] First turn — full context (${sessionType}): ${contextPrefix.length} chars`)
    } else {
      // Resuming — check if we need full re-injection or just a lightweight reminder
      const lastRow = getDb().prepare(
        'SELECT MAX(created_at) as last_at FROM project_chat_messages WHERE project_id = ? AND session_id = ?'
      ).get(projectId, sessionId)
      const hoursSince = lastRow?.last_at ? (Date.now() - new Date(lastRow.last_at).getTime()) / 3_600_000 : 999
      if (hoursSince >= settings.threshold_hours) {
        contextPrefix = systemPromptContent
        contextRule = 4
        console.log(`[ProjectChat] Resume after ${hoursSince.toFixed(1)}h gap — full re-injection (${contextPrefix.length} chars)`)
      } else {
        console.log(`[ProjectChat] Resuming CLI session: ${cliSessionId} — gap line only`)
      }
    }

    // Load JSON schema for structured mode
    let jsonSchemaStr = null
    if (responseMode === 'structured') {
      try {
        jsonSchemaStr = readFileSync(join(SERVER_DIR, 'services', 'projectChatSchema.json'), 'utf8')
      } catch (err) {
        console.error('[ProjectChat] Failed to read schema file:', err.message)
      }
    }

    // Build prompt with context injection prefix
    let fullPrompt = req.body.message.trim()
    if (contextPrefix) {
      fullPrompt = contextPrefix + '\n\n---\n\n' + fullPrompt
    }
    if (req.body.contextPrefix) {
      fullPrompt = req.body.contextPrefix + '\n\n' + fullPrompt
    }

    // Store user message in DB
    projectChat.addMessage(projectId, 'user', req.body.message.trim(), null, sessionId)

    // SSE headers — router must not auto-end response
    setupSseResponse(res)

    const abortController = new AbortController()
    req.on('close', () => abortController.abort())

    const stopHeartbeat = startSseHeartbeat(res)

    let lastTextChunk = ''
    try {
      // Resolve engine: frontend-sent engine wins (prevents race when user
      // just changed the dropdown); fall back to project record.
      const chatEngine = req.body.engine
        || (isReviewSession ? project.review_engine : project.chat_engine)
        || 'claude-code'

      const result = await spawnCliChatStream({
        projectPath: resolvedProjectPath,
        prompt: fullPrompt,
        systemPrompt: null,  // context injected via message prefix
        jsonSchema: jsonSchemaStr,
        model: chatModel,
        resumeSessionId: cliSessionId,
        responseMode,
        engine: chatEngine,
        onEvent: (event) => {
          if (event.type === 'assistant' && event.message?.content) {
            for (const block of event.message.content) {
              if (block.type === 'text' && block.text) {
                lastTextChunk = block.text
                res.write(`data: ${JSON.stringify({ type: 'text', text: block.text })}\n\n`)
              } else if (block.type === 'tool_use') {
                const toolName = block.name || 'tool'
                const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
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
        console.error('[ProjectChat SSE] CLI error:', result.error)
        res.write(`data: ${JSON.stringify({ type: 'error', message: result.error })}\n\n`)
        res.end()
        return
      }

      // Store CLI session ID for future --resume
      if (result.sessionId && sessionId) {
        try {
          projectChat.updateSession(sessionId, { cli_session_id: result.sessionId })
        } catch { /* non-critical */ }
      }

      // Extract reply and operations
      let reply = ''
      let operations = []

      if (responseMode === 'structured' && result.structuredOutput) {
        const so = typeof result.structuredOutput === 'string'
          ? JSON.parse(result.structuredOutput)
          : result.structuredOutput
        reply = so.reply || result.result || ''
        operations = so.operations || []
      } else {
        try {
          const parsed = typeof result.result === 'object' && result.result !== null
            ? result.result
            : JSON.parse(result.result)
          reply = parsed.reply || (typeof result.result === 'string' ? result.result : '')
          operations = parsed.operations || []
        } catch {
          reply = result.result || lastTextChunk || ''
        }
      }

      // Validate operations
      const { valid, rejected, needsRetry } = projectChat.processCliOperations(projectId, operations)

      // Add valid operations to canvas
      for (const op of valid) {
        try {
          if (op.op === 'add_task') {
            projectChat.addCanvasItem(projectId, {
              section: 'proposed_tasks',
              content: JSON.stringify({ title: op.title, description: op.description, stage: op.stage, priority: op.priority, sort_order: op.sort_order }),
              sourceMessageId: null,
            })
          } else if (op.op === 'remove_task') {
            projectChat.addCanvasItem(projectId, { section: 'removals', content: `${op.task_id}: ${op.reason || 'Removed'}`, sourceMessageId: null })
          } else if (op.op === 'edit_task') {
            const updateDesc = JSON.stringify({ task_id: op.task_id, updates: op.updates })
            projectChat.addCanvasItem(projectId, { section: 'task_changes', content: updateDesc, sourceMessageId: null })
          } else if (op.op === 'reorder') {
            const reorderDesc = JSON.stringify({ task_id: op.task_id, sort_order: op.sort_order })
            projectChat.addCanvasItem(projectId, { section: 'task_changes', content: reorderDesc, sourceMessageId: null })
          } else if (op.op === 'add_decision') {
            projectChat.addCanvasItem(projectId, { section: 'decisions', content: op.content, sourceMessageId: null })
          } else if (op.op === 'add_question') {
            projectChat.addCanvasItem(projectId, { section: 'questions', content: op.content, sourceMessageId: null })
          } else if (op.op === 'brief_change') {
            projectChat.addCanvasItem(projectId, { section: 'brief_changes', content: op.content, sourceMessageId: null })
          }
        } catch (canvasErr) {
          console.error('[ProjectChat SSE] Canvas add failed:', canvasErr.message)
        }
      }

      // Store assistant message
      const meta = {
        usage: result.usage || {},
        cost: result.cost ?? null,
        operations: valid.length > 0 ? valid : undefined,
        rejected: rejected.length > 0 ? rejected : undefined,
        contextRule,
      }
      projectChat.addMessage(projectId, 'assistant', reply, meta, sessionId)

      // Send final SSE event
      res.write(`data: ${JSON.stringify({
        type: 'done',
        reply,
        operations: valid,
        rejected,
        needsRetry,
        usage: result.usage || {},
        cost: result.cost ?? null,
        sessionId: result.sessionId || null,
      })}\n\n`)

    } catch (err) {
      stopHeartbeat()
      res.write(`data: ${JSON.stringify({ type: 'error', message: err.message || 'Stream failed' })}\n\n`)
    }

    stopHeartbeat()
    res.end()
  }, { sse: true })

  // ── Chat surface settings (Project Chat / Review) ─────────────────────
  router.get('/api/project-chat/:id/chat-settings', (req, res) => {
    res.json(200, chatSettings.getSettings('project', req.params.id))
  })

  router.put('/api/project-chat/:id/chat-settings', (req, res) => {
    try {
      const result = chatSettings.updateSettings('project', req.params.id, req.body)
      res.json(200, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })
}
