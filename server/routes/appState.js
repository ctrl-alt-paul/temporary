/**
 * App state routes — global settings and chat last state.
 * @module server/routes/appState
 */

import * as data from '../configStore.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/app-state', (req, res) => {
    res.json(200, data.getAppState())
  })

  router.put('/api/app-state', (req, res) => {
    res.json(200, data.putAppState(req.body))
  })
}
