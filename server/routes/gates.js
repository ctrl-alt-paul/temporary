/**
 * Gate routes — validate, request, approve, reject, sendback, advance, pending, history.
 * @module server/routes/gates
 */

import * as gates from '../services/gateService.js'
import * as projects from '../services/projectService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Validate advancement
  router.get('/api/gates/validate/:id', (req, res) => {
    res.json(200, gates.validateAdvancement(req.params.id))
  })

  // Pending list
  router.get('/api/gates/pending', (req, res) => {
    res.json(200, { gates: gates.getPendingGates() })
  })

  // Request advancement
  router.post('/api/gates/request/:id', (req, res) => {
    const result = gates.requestAdvancement(req.params.id, req.body)
    res.json(result.ok ? 200 : 400, result)
  })

  // Approve advancement
  router.post('/api/gates/approve/:id', async (req, res) => {
    const result = await gates.approveAdvancement(req.params.id, req.body.notes)
    res.json(result.ok ? 200 : 400, result)
  })

  // Reject advancement
  router.post('/api/gates/reject/:id', (req, res) => {
    const result = gates.rejectAdvancement(req.params.id, req.body.reason)
    res.json(result.ok ? 200 : 400, result)
  })

  // Send back
  router.post('/api/gates/sendback/:id', async (req, res) => {
    const result = await gates.sendBack(req.params.id, req.body.reason)
    res.json(result.ok ? 200 : 400, result)
  })

  // Direct advance
  router.post('/api/gates/advance/:id', async (req, res) => {
    const result = await gates.directAdvance(req.params.id, req.body.notes)
    if (result.ok && result.fromStage) {
      try {
        projects.writePhaseDoc(req.params.id, result.fromStage)
        projects.updateProjectIndex(req.params.id)
        projects.gitCommitTask(req.params.id, null, `Stage complete: ${result.fromStage}`)
          .catch(() => {})
      } catch (e) {
        console.error('[Gate Advance] Phase doc/INDEX update failed:', e.message)
      }
    }
    res.json(result.ok ? 200 : 400, result)
  })

  // History for project
  router.get('/api/gates/history/:id', (req, res) => {
    res.json(200, { history: gates.getGateHistory(req.params.id) })
  })
}
