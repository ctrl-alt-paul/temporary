/**
 * Market validation routes — trigger and retrieve validation reports.
 * @module server/routes/marketValidation
 */

import * as mvService from '../services/marketValidationService.js'
import { ValidationError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // ─── Get Reports ────────────────────────────────────────────────────────

  router.get('/api/market-validations/:id', (req, res) => {
    try {
      const report = mvService.getReport(req.params.id)
      res.json(200, { report })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  router.get('/api/market-validations/project/:projectId', (req, res) => {
    const report = mvService.getReportForProject(req.params.projectId)
    res.json(200, { report })
  })

  router.get('/api/market-validations/proposal/:proposalId', (req, res) => {
    const reports = mvService.getReportsForProposal(req.params.proposalId)
    res.json(200, { reports, report: reports[0] || null })
  })

  router.get('/api/market-validations/idea/:ideaId', (req, res) => {
    const report = mvService.getReportForIdea(req.params.ideaId)
    res.json(200, { report })
  })

  // ─── Trigger Validation ─────────────────────────────────────────────────

  router.post('/api/market-validations/proposal/:proposalId', (req, res) => {
    const depth = req.body?.depth || 'standard'
    const model = req.body?.model || null
    validateDepth(depth)
    const reportId = mvService.runValidation('proposal', req.params.proposalId, depth, model)
    res.json(202, { report_id: reportId, status: 'running' })
  })

  router.post('/api/market-validations/project/:projectId', (req, res) => {
    const depth = req.body?.depth || 'standard'
    const model = req.body?.model || null
    validateDepth(depth)
    const reportId = mvService.runValidation('project', req.params.projectId, depth, model)
    res.json(202, { report_id: reportId, status: 'running' })
  })

  router.post('/api/market-validations/idea/:ideaId', (req, res) => {
    const depth = req.body?.depth || 'standard'
    const model = req.body?.model || null
    validateDepth(depth)
    const reportId = mvService.runValidation('idea', req.params.ideaId, depth, model)
    res.json(202, { report_id: reportId, status: 'running' })
  })

  router.post('/api/market-validations/standalone', (req, res) => {
    const { description, depth = 'standard', model = null } = req.body || {}
    if (!description || typeof description !== 'string' || description.trim().length < 10) {
      return res.json(400, { error: 'description is required (min 10 characters)' })
    }
    validateDepth(depth)
    const reportId = mvService.runValidation('standalone', description.trim(), depth, model)
    res.json(202, { report_id: reportId, status: 'running' })
  })

  // ─── Create Tasks from Report ─────────────────────────────────────────

  router.post('/api/market-validations/:id/create-tasks', (req, res) => {
    try {
      const result = mvService.createTasksFromReport(req.params.id)
      res.json(200, result)
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      res.json(400, { error: err.message })
    }
  })
}

function validateDepth(depth) {
  if (depth !== 'standard' && depth !== 'deep') {
    throw new ValidationError('depth must be "standard" or "deep"')
  }
}
