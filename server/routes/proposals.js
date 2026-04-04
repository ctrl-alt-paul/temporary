/**
 * Proposal routes — discovery proposal CRUD and actions.
 * @module server/routes/proposals
 */

import * as proposalService from '../services/proposalService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List proposals with optional filters
  router.get('/api/proposals', (req, res) => {
    const filters = {}
    if (req.query.status) filters.status = req.query.status
    if (req.query.type) filters.type = req.query.type
    if (req.query.project_id) filters.target_project_id = req.query.project_id
    res.json(200, { proposals: proposalService.listProposals(filters) })
  })

  // Stats
  router.get('/api/proposals/stats', (req, res) => {
    res.json(200, { stats: proposalService.getProposalStats() })
  })

  // Get proposal
  router.get('/api/proposals/:id', (req, res) => {
    try {
      const proposal = proposalService.getProposal(req.params.id)
      res.json(200, { proposal })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Create proposal
  router.post('/api/proposals', (req, res) => {
    try {
      const proposal = proposalService.createProposal(req.body)
      res.json(201, { proposal })
    } catch (err) {
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })

  // Update proposal
  router.patch('/api/proposals/:id', (req, res) => {
    try {
      const proposal = proposalService.updateProposal(req.params.id, req.body)
      res.json(200, { proposal })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Approve proposal
  router.post('/api/proposals/:id/approve', (req, res) => {
    try {
      const route = req.body.route
      let proposal
      if (route === 'project_chat') {
        proposal = proposalService.approveToProjectChat(req.params.id, req.body.ceo_notes)
      } else {
        proposal = proposalService.approveToIdeasLab(req.params.id, req.body.ceo_notes)
      }
      res.json(200, { proposal })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })

  // Reject proposal
  router.post('/api/proposals/:id/reject', (req, res) => {
    try {
      const proposal = proposalService.rejectProposal(req.params.id, req.body.reason)
      res.json(200, { proposal })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Shelve proposal
  router.post('/api/proposals/:id/shelve', (req, res) => {
    try {
      const proposal = proposalService.shelveProposal(req.params.id)
      res.json(200, { proposal })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Merge proposals
  router.post('/api/proposals/:id/merge', (req, res) => {
    try {
      if (!req.body.target_id) return res.json(400, { error: 'target_id is required' })
      const proposal = proposalService.mergeProposals(req.body.target_id, req.params.id)
      res.json(200, { proposal })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Soft delete (set status to rejected)
  router.delete('/api/proposals/:id', (req, res) => {
    try {
      const proposal = proposalService.rejectProposal(req.params.id, 'Deleted')
      res.json(200, { proposal })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })
}
