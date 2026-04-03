/**
 * GitHub routes — create, link, disconnect, push, auto-push, branch info.
 * @module server/routes/github
 */

import * as github from '../services/githubService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Create repo
  router.post('/api/github/create/:id', async (req, res) => {
    try {
      res.json(200, await github.createGithubRepo(req.params.id))
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Link existing repo
  router.post('/api/github/link/:id', async (req, res) => {
    try {
      res.json(200, await github.linkGithubRepo(req.params.id, req.body.repoUrl))
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Disconnect
  router.post('/api/github/disconnect/:id', (req, res) => {
    res.json(200, github.disconnectGithub(req.params.id))
  })

  // Push now
  router.post('/api/github/push/:id', async (req, res) => {
    const result = await github.pushToGithub(req.params.id)
    res.json(result.ok ? 200 : 400, result)
  })

  // Toggle auto-push
  router.post('/api/github/auto-push/:id', (req, res) => {
    res.json(200, github.setGithubPushEnabled(req.params.id, req.body.enabled))
  })

  // Branch info
  router.get('/api/github/branch/:id', async (req, res) => {
    const branch = await github.getCurrentBranch(req.params.id)
    const activeBranch = await github.findActiveStageBranch(req.params.id)
    res.json(200, { currentBranch: branch, activeStageBranch: activeBranch })
  })
}
