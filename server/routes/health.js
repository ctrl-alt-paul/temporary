/**
 * Health check route.
 * @module server/routes/health
 */

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/health', (req, res) => {
    res.json(200, { ok: true })
  })
}
