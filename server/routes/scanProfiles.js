/**
 * Scan profile routes — scan configuration management.
 * @module server/routes/scanProfiles
 */

import * as scanProfileService from '../services/scanProfileService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List profiles
  router.get('/api/scan-profiles', (req, res) => {
    res.json(200, { profiles: scanProfileService.listProfiles() })
  })

  // Create profile
  router.post('/api/scan-profiles', (req, res) => {
    try {
      const profile = scanProfileService.createProfile(req.body)
      res.json(201, { profile })
    } catch (err) {
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })

  // Update profile
  router.put('/api/scan-profiles/:id', (req, res) => {
    try {
      const profile = scanProfileService.updateProfile(req.params.id, req.body)
      res.json(200, { profile })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Delete profile
  router.delete('/api/scan-profiles/:id', (req, res) => {
    try {
      scanProfileService.deleteProfile(req.params.id)
      res.json(200, { ok: true })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Run a profile now
  router.post('/api/scan-profiles/:id/run', (req, res) => {
    try {
      const scanRun = scanProfileService.runProfile(req.params.id)
      res.json(202, { scan: scanRun })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })
}
