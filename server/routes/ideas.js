/**
 * Ideas Lab routes — idea CRUD, messages, canvas, briefs, CLI streaming.
 * @module server/routes/ideas
 */

import { homedir } from 'node:os'
import * as ideas from '../services/ideasService.js'
import { parseCanvasExtractions } from '../services/canvasExtractor.js'
import { buildIdeasLabSystemPrompt } from '../prompts/ideasLabPromptBuilder.js'
import { spawnCliChatStream } from '../services/cliEngineService.js'
import { setupSseResponse } from '../utils/sse.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List ideas
  router.get('/api/ideas', (req, res) => {
    res.json(200, { ideas: ideas.listIdeas() })
  })

  // Create idea
  router.post('/api/ideas', (req, res) => {
    if (!req.body.name?.trim()) return res.json(400, { error: 'name is required' })
    const idea = ideas.createIdea(req.body.name.trim())
    res.json(201, { idea })
  })

  // Parse extractions from assistant response
  router.post('/api/ideas/parse-extractions', (req, res) => {
    if (!req.body.content) return res.json(400, { error: 'content is required' })
    const result = parseCanvasExtractions(req.body.content, req.body.sourceMessageId || null)
    res.json(200, result)
  })

  // Get idea
  router.get('/api/ideas/:id', (req, res) => {
    const idea = ideas.getIdea(req.params.id)
    if (!idea) return res.json(404, { error: 'Idea not found' })
    const messages = ideas.getMessages(idea.id)
    const canvas = ideas.getCanvasState(idea.id)
    const brief = ideas.getLatestBrief(idea.id)
    res.json(200, { idea, messages, canvas, brief })
  })

  // Update idea
  router.patch('/api/ideas/:id', (req, res) => {
    const idea = ideas.updateIdea(req.params.id, req.body)
    if (!idea) return res.json(404, { error: 'Idea not found' })
    res.json(200, { idea })
  })

  // Delete (archive) idea
  router.delete('/api/ideas/:id', (req, res) => {
    ideas.deleteIdea(req.params.id)
    res.json(200, { ok: true })
  })

  // Duplicate idea
  router.post('/api/ideas/:id/duplicate', (req, res) => {
    const newIdea = ideas.duplicateIdea(req.params.id)
    res.json(201, { idea: newIdea })
  })

  // Get messages
  router.get('/api/ideas/:id/messages', (req, res) => {
    res.json(200, { messages: ideas.getMessages(req.params.id) })
  })

  // Add message
  router.post('/api/ideas/:id/messages', (req, res) => {
    if (!req.body.content?.trim()) return res.json(400, { error: 'content is required' })
    const role = req.body.role || 'user'
    if (!['user', 'assistant'].includes(role)) return res.json(400, { error: 'role must be user or assistant' })
    const msg = ideas.addMessage(req.params.id, role, req.body.content.trim(), req.body.meta || null)
    res.json(200, { message: msg })
  })

  // Get canvas state
  router.get('/api/ideas/:id/canvas', (req, res) => {
    res.json(200, { canvas: ideas.getCanvasState(req.params.id) })
  })

  // Add canvas item
  router.post('/api/ideas/:id/canvas', (req, res) => {
    if (!req.body.section || !req.body.content?.trim()) return res.json(400, { error: 'section and content are required' })
    try {
      const item = ideas.addCanvasItem(req.params.id, {
        section: req.body.section,
        content: req.body.content.trim(),
        priority: req.body.priority,
        severity: req.body.severity,
        blocking: req.body.blocking,
        rationale: req.body.rationale,
        sourceMessageId: req.body.sourceMessageId,
      })
      res.json(201, { item })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Update canvas item
  router.patch('/api/ideas/:id/canvas/:itemId', (req, res) => {
    const item = ideas.updateCanvasItem(req.params.itemId, req.body)
    if (!item) return res.json(404, { error: 'Canvas item not found' })
    res.json(200, { item })
  })

  // Delete canvas item
  router.delete('/api/ideas/:id/canvas/:itemId', (req, res) => {
    ideas.deleteCanvasItem(req.params.itemId)
    res.json(200, { ok: true })
  })

  // Canvas state for prompt
  router.get('/api/ideas/:id/prompt-state', (req, res) => {
    const idea = ideas.getIdea(req.params.id)
    if (!idea) return res.json(404, { error: 'Idea not found' })
    const canvasText = ideas.buildCanvasStateForPrompt(req.params.id)
    const systemPrompt = buildIdeasLabSystemPrompt(canvasText, idea.name)
    res.json(200, { systemPrompt, canvasText })
  })

  // Generate brief
  router.post('/api/ideas/:id/brief', (req, res) => {
    try {
      const brief = ideas.generateBrief(req.params.id)
      res.json(201, { brief })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get brief
  router.get('/api/briefs/:id', (req, res) => {
    const brief = ideas.getBrief(req.params.id)
    if (!brief) return res.json(404, { error: 'Brief not found' })
    res.json(200, { brief })
  })

  // Retract brief
  router.post('/api/briefs/:id/retract', (req, res) => {
    try {
      const result = ideas.retractBrief(req.params.id)
      res.json(200, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Approve brief
  router.post('/api/briefs/:id/approve', (req, res) => {
    const result = ideas.approveBrief(req.params.id)
    if (!result) return res.json(404, { error: 'Brief not found' })
    if (result.projectId) {
      // Lazy import to avoid circular dep
      import('../services/projectService.js').then(p => {
        p.gitInit(result.projectId).catch(err => console.error('[Brief Approve] Git init failed:', err.message))
      })
    }
    res.json(200, { brief: result.brief, projectId: result.projectId })
  })

  // ── CLI engine stream for Ideas Lab ──────────────────────────────────────
  // SSE endpoint — same pattern as projectChat stream but for ideas.
  // Only used when engine != 'openclaw'. OC gateway uses WebSocket path.
  router.post('/api/ideas/:id/stream', async (req, res) => {
    const ideaId = req.params.id
    const idea = ideas.getIdea(ideaId)
    if (!idea) return res.json(404, { error: 'Idea not found' })
    if (!req.body.message?.trim()) return res.json(400, { error: 'message is required' })

    const engine = req.body.engine || idea.chat_engine || 'claude-code'
    const model = req.body.model || idea.chat_model || null

    // Build system prompt from canvas state
    const canvasText = ideas.buildCanvasStateForPrompt(ideaId)
    const systemPrompt = buildIdeasLabSystemPrompt(canvasText, idea.name)

    // CLI working directory — ideas don't have projects, use workspace root
    const workspacePath = `${homedir()}/.openclaw/workspace`

    // Resolve CLI session ID for resume
    const sessionId = req.body.sessionId || null
    let cliSessionId = null
    if (idea.cli_session_id) cliSessionId = idea.cli_session_id

    // Store user message
    ideas.addMessage(ideaId, 'user', req.body.message.trim())

    setupSseResponse(res)
    const abortController = new AbortController()
    req.on('close', () => abortController.abort())

    const keepAlive = setInterval(() => {
      try { res.write(': ping\n\n') } catch { clearInterval(keepAlive) }
    }, 15_000)

    let lastTextChunk = ''
    try {
      const result = await spawnCliChatStream({
        projectPath: workspacePath,
        prompt: req.body.message.trim(),
        systemPrompt,
        model,
        resumeSessionId: cliSessionId,
        engine,
        responseMode: 'streaming',
        onEvent: (event) => {
          if (event.type === 'assistant' && event.message?.content) {
            for (const block of event.message.content) {
              if (block.type === 'text' && block.text) {
                lastTextChunk = block.text
                res.write(`data: ${JSON.stringify({ type: 'text', text: block.text })}\n\n`)
              } else if (block.type === 'tool_use') {
                res.write(`data: ${JSON.stringify({ type: 'tool', tool: block.name || 'tool' })}\n\n`)
              }
            }
          }
        },
        timeout: 600_000,
        abortController,
      })

      clearInterval(keepAlive)

      if (result.error) {
        res.write(`data: ${JSON.stringify({ type: 'error', message: result.error })}\n\n`)
        res.end()
        return
      }

      // Store CLI session ID for resume
      if (result.sessionId) {
        ideas.updateIdea(ideaId, { cli_session_id: result.sessionId })
      }

      const reply = result.result || lastTextChunk || ''

      // Parse canvas extractions from response
      const extractions = parseCanvasExtractions(reply, null)

      // Store assistant message
      ideas.addMessage(ideaId, 'assistant', reply, extractions.length > 0 ? JSON.stringify({ extractions }) : null)

      // Auto-apply extractions to canvas
      if (extractions.length > 0) {
        for (const ext of extractions) {
          try {
            ideas.addCanvasItem(ideaId, {
              section: ext.section,
              content: ext.content,
              priority: ext.priority || null,
              severity: ext.severity || null,
              blocking: ext.blocking || false,
              rationale: ext.rationale || null,
            })
          } catch { /* best effort */ }
        }
      }

      res.write(`data: ${JSON.stringify({
        type: 'done',
        reply,
        extractions: extractions.length,
        usage: result.usage || null,
        cost: result.cost ?? null,
        sessionId: result.sessionId || null,
      })}\n\n`)

    } catch (err) {
      clearInterval(keepAlive)
      res.write(`data: ${JSON.stringify({ type: 'error', message: err.message || 'Stream failed' })}\n\n`)
    }

    clearInterval(keepAlive)
    res.end()
  }, { sse: true })

  // Engine + model preferences for an idea
  router.get('/api/ideas/:id/engine', (req, res) => {
    const idea = ideas.getIdea(req.params.id)
    if (!idea) return res.json(404, { error: 'Idea not found' })
    res.json(200, { chat_engine: idea.chat_engine || 'openclaw', chat_model: idea.chat_model || null })
  })

  router.put('/api/ideas/:id/engine', (req, res) => {
    const idea = ideas.getIdea(req.params.id)
    if (!idea) return res.json(404, { error: 'Idea not found' })
    const updates = {}
    if (req.body.chat_engine !== undefined) updates.chat_engine = req.body.chat_engine
    if (req.body.chat_model !== undefined) updates.chat_model = req.body.chat_model
    ideas.updateIdea(req.params.id, updates)
    res.json(200, { ok: true, ...updates })
  })
}
