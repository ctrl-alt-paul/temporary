/**
 * Department routes — list, get, update, playbook.
 * @module server/routes/departments
 */

import * as departments from '../services/departmentService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List
  router.get('/api/departments', (req, res) => {
    res.json(200, { departments: departments.listDepartments() })
  })

  // Get one
  router.get('/api/departments/:id', (req, res) => {
    const dept = departments.getDepartment(req.params.id)
    if (!dept) return res.json(404, { error: 'Department not found' })
    const stats = departments.getDepartmentStats(req.params.id)
    res.json(200, { department: dept, stats })
  })

  // Update config
  router.patch('/api/departments/:id', (req, res) => {
    const dept = departments.updateDepartment(req.params.id, req.body)
    if (!dept) return res.json(404, { error: 'Department not found' })
    res.json(200, { department: dept })
  })

  // Get playbook
  router.get('/api/departments/:id/playbook', (req, res) => {
    res.json(200, { playbook: departments.getPlaybook(req.params.id) })
  })

  // Update playbook
  router.put('/api/departments/:id/playbook', (req, res) => {
    res.json(200, { playbook: departments.updatePlaybook(req.params.id, req.body) })
  })
}
