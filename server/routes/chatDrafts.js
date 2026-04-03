/**
 * Chat draft routes — get/save drafts keyed by context.
 * @module server/routes/chatDrafts
 */

import * as chatDraftService from '../services/chatDraftService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/chat-draft/:key', (req, res) => {
    res.json(200, { draft: chatDraftService.getDraft(req.params.key) })
  })

  router.put('/api/chat-draft/:key', (req, res) => {
    const draft = typeof req.body.draft === 'string' ? req.body.draft : ''
    chatDraftService.saveDraft(req.params.key, draft)
    res.json(200, { ok: true })
  })
}
