/**
 * Impact assessment routes — staleness, assessments, items, questions.
 * @module server/routes/impact
 */

import * as impact from '../services/impactService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Check brief staleness
  router.get('/api/impact/staleness/:id', (req, res) => {
    res.json(200, impact.checkBriefStaleness(req.params.id))
  })

  // Create assessment
  router.post('/api/impact/assessments', (req, res) => {
    try {
      const result = impact.createAssessment(req.body.projectId, req.body.fromBriefId, req.body.toBriefId)
      res.json(201, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get assessment
  router.get('/api/impact/assessments/:id', (req, res) => {
    const assessment = impact.getAssessment(req.params.id)
    if (!assessment) return res.json(404, { error: 'Assessment not found' })
    res.json(200, { assessment })
  })

  // Active assessment for project
  router.get('/api/impact/active/:id', (req, res) => {
    res.json(200, { assessment: impact.getActiveAssessment(req.params.id) })
  })

  // Update assessment status
  router.post('/api/impact/assessments/status/:id', (req, res) => {
    try {
      impact.updateAssessmentStatus(req.params.id, req.body.status)
      res.json(200, { ok: true })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Update assessment item
  router.patch('/api/impact/items/:id', (req, res) => {
    impact.updateAssessmentItem(req.params.id, req.body)
    res.json(200, { ok: true })
  })

  // CEO decision on item
  router.post('/api/impact/items/decide/:id', (req, res) => {
    try {
      impact.decideOnItem(req.params.id, req.body.decision, req.body.notes)
      res.json(200, { ok: true })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Add question
  router.post('/api/impact/questions/:id', (req, res) => {
    const q = impact.addQuestion(req.params.id, req.body.question)
    res.json(201, q)
  })

  // Answer question
  router.post('/api/impact/questions/answer/:id', (req, res) => {
    const result = impact.answerQuestion(req.params.id, req.body.answer)
    res.json(200, result)
  })
}
