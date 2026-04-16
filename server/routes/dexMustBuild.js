/**
 * Phase B 08f must-build endpoints that don't fit existing route groups.
 *   - POST   /api/tasks/bulk                  — transactional bulk create
 *   - PATCH  /api/briefs/:id                  — update draft brief
 *   - POST   /api/dex/projects/:id/notes      — append project note
 *   - GET    /api/dex/projects/:id/notes      — list project notes
 *   - POST   /api/dex/global/notes            — append global note
 *   - GET    /api/dex/global/notes            — list global notes
 *   - PATCH  /api/dex/notes/project/:id/pin   — pin/unpin project note
 *   - PATCH  /api/dex/notes/global/:id/pin    — pin/unpin global note
 *   - DELETE /api/dex/notes/project/:id       — delete project note
 *   - DELETE /api/dex/notes/global/:id        — delete global note
 *
 * @module server/routes/dexMustBuild
 */
import { bulkCreateTasks, BulkValidationError } from '../services/taskBulkService.js'
import { updateBrief } from '../services/briefService.js'
import * as memoryService from '../services/dex/memoryService.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // Bulk tasks
  router.post('/api/tasks/bulk', (req, res) => {
    try {
      const result = bulkCreateTasks(req.body || {})
      res.json(201, result)
    } catch (err) {
      if (err instanceof BulkValidationError) return res.json(400, { error: 'validation_failed', errors: err.errors })
      res.json(500, { error: err.message })
    }
  })

  // Update brief
  router.patch('/api/briefs/:id', (req, res) => {
    try {
      const content = req.body?.content_json || req.body
      const result = updateBrief(req.params.id, content)
      res.json(200, result)
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      res.json(500, { error: err.message })
    }
  })

  // Project notes
  router.post('/api/dex/projects/:id/notes', (req, res) => {
    try {
      const note = memoryService.appendProjectNote({ project_id: req.params.id, body: req.body?.body })
      res.json(201, { note })
    } catch (err) { res.json(400, { error: err.message }) }
  })

  router.get('/api/dex/projects/:id/notes', (req, res) => {
    try {
      const notes = memoryService.listProjectNotes({
        project_id: req.params.id,
        pinned: req.query.pinned === 'true' ? true : req.query.pinned === 'false' ? false : null,
        since: req.query.since,
        limit: req.query.limit,
      })
      res.json(200, { notes })
    } catch (err) { res.json(400, { error: err.message }) }
  })

  router.patch('/api/dex/notes/project/:id/pin', (req, res) => {
    const note = memoryService.setProjectNotePinned(req.params.id, req.body?.pinned === true)
    if (!note) return res.json(404, { error: 'note_not_found' })
    res.json(200, { note })
  })

  router.delete('/api/dex/notes/project/:id', (req, res) => {
    const note = memoryService.deleteProjectNote(req.params.id)
    if (!note) return res.json(404, { error: 'note_not_found' })
    res.json(200, { deleted: note })
  })

  // Global notes
  router.post('/api/dex/global/notes', (req, res) => {
    try {
      const note = memoryService.appendGlobalNote({ body: req.body?.body })
      res.json(201, { note })
    } catch (err) { res.json(400, { error: err.message }) }
  })

  router.get('/api/dex/global/notes', (req, res) => {
    const notes = memoryService.listGlobalNotes({
      pinned: req.query.pinned === 'true' ? true : req.query.pinned === 'false' ? false : null,
      since: req.query.since,
      limit: req.query.limit,
    })
    res.json(200, { notes })
  })

  router.patch('/api/dex/notes/global/:id/pin', (req, res) => {
    const note = memoryService.setGlobalNotePinned(req.params.id, req.body?.pinned === true)
    if (!note) return res.json(404, { error: 'note_not_found' })
    res.json(200, { note })
  })

  router.delete('/api/dex/notes/global/:id', (req, res) => {
    const note = memoryService.deleteGlobalNote(req.params.id)
    if (!note) return res.json(404, { error: 'note_not_found' })
    res.json(200, { deleted: note })
  })
}
