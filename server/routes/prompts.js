/**
 * Prompt CRUD routes.
 * @module server/routes/prompts
 */

import * as data from '../configStore.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/prompts', (req, res) => {
    res.json(200, { prompts: data.getPrompts() })
  })

  router.post('/api/prompts', (req, res) => {
    const result = data.addPrompt(req.body)
    res.json(201, result.prompt)
  })

  router.patch('/api/prompts/:id', (req, res) => {
    const result = data.updatePrompt(req.params.id, req.body)
    if (!result.ok) return res.json(400, { error: result.error })
    res.json(200, result.prompt)
  })

  router.delete('/api/prompts/:id', (req, res) => {
    const result = data.deletePrompt(req.params.id)
    if (!result.ok) return res.json(400, { error: result.error })
    res.json(200, {})
  })
}
