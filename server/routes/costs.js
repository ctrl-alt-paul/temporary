/**
 * Costs route — credits overview across all providers.
 * @module server/routes/costs
 */

import { getCreditsOverview } from '../services/costService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/costs/credits', async (req, res) => {
    res.json(200, await getCreditsOverview())
  })
}
