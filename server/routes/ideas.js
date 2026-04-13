/**
 * Ideas Lab routes — idea CRUD, messages, canvas, briefs, CLI streaming.
 * @module server/routes/ideas
 */

import { homedir } from 'node:os'
import * as ideas from '../services/ideasService.js'
import { parseCanvasExtractions } from '../services/canvasExtractor.js'
import { buildIdeasLabSystemPrompt } from '../prompts/ideasLabPromptBuilder.js'
import { buildContextInjection } from '../services/ideaContextService.js'
import { spawnCliChatStream } from '../services/cliEngineService.js'
import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'
import * as chatSettings from '../services/chatSettingsService.js'

/** @param {import('../router.js').createRouter} router */
/**
 * Find a canvas item by 4-char ID prefix or match text.
 * ID takes priority; falls back to substring match on content.
 */
function findTargetItem(items, idPrefix, matchText) {
  if (idPrefix) {
    const byId = items.find(i => i.id.startsWith(idPrefix))
    if (byId) return byId
  }
  if (matchText) {
    const lower = matchText.toLowerCase()
    const byMatch = items.find(i => i.content.toLowerCase().includes(lower))
    if (byMatch) return byMatch
  }
  return null
}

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

  // Canvas state for prompt (used by OC gateway path on frontend)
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

  // ── Chat surface settings (Ideas Lab) ───────────────────────────────────
  router.get('/api/ideas/:id/chat-settings', (req, res) => {
    res.json(200, chatSettings.getSettings('ideas', req.params.id))
  })

  router.put('/api/ideas/:id/chat-settings', (req, res) => {
    try {
      const result = chatSettings.updateSettings('ideas', req.params.id, req.body)
      res.json(200, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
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

    // Context injection — Rules 1-5 determine what to prepend
    const injection = buildContextInjection(ideaId, idea)
    console.log(`[IdeasLab] Context injection rule ${injection.rule} for idea ${ideaId} (${injection.content.length} chars)`)

    // Prepend context to user message instead of using --append-system-prompt
    const fullPrompt = `${injection.content}\n\n---\n\n${req.body.message.trim()}`

    // CLI working directory — ideas don't have projects, use workspace root
    const workspacePath = `${homedir()}/.openclaw/workspace`

    // Resolve CLI session ID for resume
    let cliSessionId = idea.cli_session_id || null

    // Store user message
    ideas.addMessage(ideaId, 'user', req.body.message.trim())

    setupSseResponse(res)
    const abortController = new AbortController()
    req.on('close', () => abortController.abort())

    const stopHeartbeat = startSseHeartbeat(res)

    let lastTextChunk = ''
    try {
      const result = await spawnCliChatStream({
        projectPath: workspacePath,
        prompt: fullPrompt,
        systemPrompt: null,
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

      stopHeartbeat()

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
      const { displayText, extractions } = parseCanvasExtractions(reply, null)

      // Store assistant message
      const meta = {
        ...(extractions.length > 0 ? { extractions } : {}),
        contextRule: injection.rule,
      }
      ideas.addMessage(ideaId, 'assistant', displayText || reply, meta)

      // Auto-apply extractions to canvas (handles add, update, remove)
      if (extractions.length > 0) {
        const canvasState = ideas.getCanvasState(ideaId)
        for (const ext of extractions) {
          try {
            if (ext.action === 'add') {
              ideas.addCanvasItem(ideaId, {
                section: ext.section,
                content: ext.content,
                priority: ext.priority || null,
                severity: ext.severity || null,
                blocking: ext.blocking || false,
                rationale: ext.rationale || null,
              })
            } else if (ext.action === 'update' || ext.action === 'remove') {
              // Find target item by ID prefix or match text
              const sectionItems = canvasState.sections[ext.section] || []
              const target = findTargetItem(sectionItems, ext.id, ext.match)
              if (ext.action === 'update' && target) {
                ideas.updateCanvasItem(target.id, {
                  content: ext.content,
                  ...(ext.priority ? { priority: ext.priority } : {}),
                  ...(ext.severity ? { severity: ext.severity } : {}),
                  ...(ext.rationale ? { rationale: ext.rationale } : {}),
                })
              } else if (ext.action === 'update' && !target) {
                // Fallback: add as new item if target not found
                ideas.addCanvasItem(ideaId, {
                  section: ext.section, content: ext.content,
                  priority: ext.priority || null, severity: ext.severity || null,
                  blocking: ext.blocking || false, rationale: ext.rationale || null,
                })
              } else if (ext.action === 'remove' && target) {
                ideas.deleteCanvasItem(target.id)
              }
            }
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
        contextRule: injection.rule,
      })}\n\n`)

    } catch (err) {
      stopHeartbeat()
      res.write(`data: ${JSON.stringify({ type: 'error', message: err.message || 'Stream failed' })}\n\n`)
    }

    stopHeartbeat()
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
