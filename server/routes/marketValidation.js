/**
 * Market validation routes — validation report management (stub).
 * @module server/routes/marketValidation
 */

import * as mvService from '../services/marketValidationService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Get report by ID
  router.get('/api/market-validations/:id', (req, res) => {
    try {
      const report = mvService.getReport(req.params.id)
      res.json(200, { report })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Latest report for project
  router.get('/api/market-validations/project/:projectId', (req, res) => {
    const report = mvService.getReportForProject(req.params.projectId)
    res.json(200, { report })
  })

  // Trigger validation for proposal (stub)
  router.post('/api/market-validations/proposal/:proposalId', (req, res) => {
    const result = mvService.triggerForProposal(req.params.proposalId)
    res.json(501, result)
  })

  // Trigger validation for project (stub)
  router.post('/api/market-validations/project/:projectId', (req, res) => {
    const result = mvService.triggerForProject(req.params.projectId)
    res.json(501, result)
  })

  // Trigger validation for idea (stub)
  router.post('/api/market-validations/idea/:ideaId', (req, res) => {
    const result = mvService.triggerForIdea(req.params.ideaId)
    res.json(501, result)
  })
}
