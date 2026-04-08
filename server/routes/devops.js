/**
 * DevOps routes — project status, service actions, logs, auto-start.
 * @module server/routes/devops
 */

import { join } from 'node:path'
import * as projects from '../services/projectService.js'
import { systemctlUser, parseServiceState, isServiceEnabled, setServiceAutoStart, getGitStatus, getGitDetails, executeGitAction, getServiceLogs } from '../services/devopsService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List all projects with live status
  router.get('/api/devops/projects', async (req, res) => {
    const dbProjects = projects.listDevOpsProjects()
    const results = await Promise.all(
      dbProjects.map(async (p) => {
        const [serviceStatus, git, autoStart] = await Promise.all([
          p.service_name
            ? systemctlUser('status', p.service_name)
            : Promise.resolve({ output: '' }),
          p.path
            ? getGitStatus(p.path, p.github_repo)
            : Promise.resolve({ branch: null, lastCommitHash: null, lastCommitMessage: null, lastCommitAge: null, uncommitted: 0, behindBy: 0, aheadBy: 0, upstreamDiverged: false, branchPR: null, openPRs: [], error: null }),
          p.service_name
            ? isServiceEnabled(p.service_name)
            : Promise.resolve(false),
        ])
        const state = p.service_name ? parseServiceState(serviceStatus.output) : 'none'
        return { ...p, state, git, autoStart }
      })
    )
    res.json(200, { projects: results })
  })

  // Service action (start/stop/restart)
  router.post('/api/devops/projects/:slug/action', async (req, res) => {
    const project = projects.getDevOpsProject(req.params.slug)
    if (!project) return res.json(404, { error: 'Project not found' })
    if (!project.service_name) return res.json(400, { error: 'Project has no service configured' })
    const action = req.body.action
    if (!['start', 'stop', 'restart'].includes(action)) return res.json(400, { error: 'Invalid action' })
    const result = await systemctlUser(action, project.service_name)
    if (!result.ok) return res.json(500, { error: result.error })
    const { output: statusOutput } = await systemctlUser('status', project.service_name)
    const state = parseServiceState(statusOutput)
    res.json(200, { ok: true, state })
  })

  // Service logs
  router.get('/api/devops/projects/:slug/logs', async (req, res) => {
    const project = projects.getDevOpsProject(req.params.slug)
    if (!project) return res.json(404, { error: 'Project not found' })
    if (!project.service_name) return res.json(200, { logs: 'No service configured for this project' })
    const logs = await getServiceLogs(project.service_name)
    res.json(200, { logs })
  })

  // Git status for the PS repo itself (lightweight, no full project scan)
  router.get('/api/devops/self/git-status', async (_req, res) => {
    const selfPath = process.env.PS_PATH
      || join(process.env.HOME || '', '.openclaw/workspace/projects/mission-control')
    const git = await getGitStatus(selfPath, 'ctrl-alt-paul/mission-control')
    res.json(200, git)
  })

  // Extended git details for the Git Operations Dialog
  router.get('/api/devops/self/git-details', async (_req, res) => {
    const selfPath = process.env.PS_PATH
      || join(process.env.HOME || '', '.openclaw/workspace/projects/mission-control')
    const details = await getGitDetails(selfPath, 'ctrl-alt-paul/mission-control')
    res.json(200, details)
  })

  // Execute a curated git action on the PS repo
  router.post('/api/devops/self/git-action', async (req, res) => {
    const { action, targetBranch } = req.body
    if (!action) return res.json(400, { error: 'action is required' })
    const selfPath = process.env.PS_PATH
      || join(process.env.HOME || '', '.openclaw/workspace/projects/mission-control')
    const opts = targetBranch ? { targetBranch } : undefined
    const result = await executeGitAction(action, selfPath, 'ctrl-alt-paul/mission-control', opts)
    if (!result.ok) return res.json(400, result)
    res.json(200, result)
  })

  // Toggle auto-start
  router.post('/api/devops/projects/:slug/auto-start', async (req, res) => {
    const project = projects.getDevOpsProject(req.params.slug)
    if (!project) return res.json(404, { error: 'Project not found' })
    if (!project.service_name) return res.json(400, { error: 'Project has no service configured' })
    if (typeof req.body.enabled !== 'boolean') return res.json(400, { error: 'enabled (boolean) required' })
    const result = await setServiceAutoStart(project.service_name, req.body.enabled)
    if (!result.ok) return res.json(500, { error: result.error })
    res.json(200, { ok: true, autoStart: result.enabled })
  })
}
