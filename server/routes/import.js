/**
 * Import routes — check duplicate, scan, import from GitHub/local.
 * @module server/routes/import
 */

import * as importService from '../services/importService.js'
import * as projects from '../services/projectService.js'
import * as projectChat from '../services/projectChatService.js'
import * as github from '../services/githubService.js'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Check duplicate
  router.post('/api/import/check-duplicate', (req, res) => {
    res.json(200, importService.checkDuplicate(req.body))
  })

  // Scan GitHub repo
  router.post('/api/import/scan-github', async (req, res) => {
    if (!req.body.repoUrl) return res.json(400, { error: 'repoUrl is required' })
    try {
      const rawName = (req.body.repoUrl.replace(/.*github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '').split('/').pop()) || 'project'
      const slug = projects.ensureUniqueSlug(projects.generateSlug(rawName))
      const targetDir = join(homedir(), '.openclaw', 'workspace', 'projects', slug)

      if (!existsSync(targetDir)) {
        await github.cloneRepo(req.body.repoUrl, slug)
      }

      const assessment = await importService.scanCodebase(targetDir, { mode: req.body.mode || 'claude' })
      res.json(200, { assessment, clonedPath: targetDir, slug })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Scan codebase
  router.post('/api/import/scan', async (req, res) => {
    if (!req.body.path) return res.json(400, { error: 'path is required' })
    try {
      const assessment = await importService.scanCodebase(req.body.path, { mode: req.body.mode || 'claude' })
      res.json(200, { assessment })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Import from GitHub
  router.post('/api/import/github', async (req, res) => {
    if (!req.body.repoUrl) return res.json(400, { error: 'repoUrl is required' })
    try {
      const project = await importService.importFromGithub({
        repoUrl: req.body.repoUrl,
        name: req.body.name,
        assessment: req.body.assessment,
        startStage: req.body.startStage,
      })
      if (project?.id) projectChat.setNeedsAssessment(project.id)
      res.json(200, { project })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Import from local path
  router.post('/api/import/local', (req, res) => {
    if (!req.body.path) return res.json(400, { error: 'path is required' })
    try {
      const project = importService.importProject({
        name: req.body.name || req.body.path.split('/').pop(),
        localPath: req.body.path,
        assessment: req.body.assessment,
        startStage: req.body.startStage,
      })
      if (project?.id) projectChat.setNeedsAssessment(project.id)
      res.json(200, { project })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })
}
