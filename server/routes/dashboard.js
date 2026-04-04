/**
 * Dashboard routes — stats, approvals, proposals, activity feed.
 * @module server/routes/dashboard
 */

import * as projects from '../services/projectService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/dashboard/stats', (req, res) => {
    res.json(200, projects.getDashboardStats())
  })

  router.get('/api/dashboard/approvals', (req, res) => {
    res.json(200, { approvals: projects.getPendingApprovals() })
  })

  router.get('/api/dashboard/proposals', (req, res) => {
    res.json(200, { proposals: projects.getPendingProposals(5) })
  })

  router.get('/api/dashboard/activity', (req, res) => {
    res.json(200, { activity: projects.getRecentActivity(20) })
  })
}
