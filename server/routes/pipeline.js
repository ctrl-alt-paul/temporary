/**
 * Pipeline/project routes — CRUD, stage settings, build engine, analytics, review, archives.
 * @module server/routes/pipeline
 */

import * as projects from '../services/projectService.js'
import * as stageSettings from '../services/stageSettingsService.js'
import * as workflowPresets from '../services/dex/workflowPresets.js'
import { getBuildEngine, setBuildEngine } from '../services/projectService.js'
import { ENGINE_MODELS, fetchCursorModels } from '../services/modelRegistryService.js'
import { runDexReview } from '../services/dexReviewService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List pipeline projects
  router.get('/api/pipeline/projects', (req, res) => {
    res.json(200, { projects: projects.listProjects(), stages: projects.PROJECT_STAGES })
  })

  // Create project from brief
  router.post('/api/pipeline/projects', (req, res) => {
    if (!req.body.briefId) return res.json(400, { error: 'briefId required' })
    try {
      const project = projects.createProjectFromBrief(req.body.briefId)
      res.json(201, { project })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get project detail
  router.get('/api/pipeline/projects/:id', (req, res) => {
    const detail = projects.getProjectWithDetails(req.params.id)
    if (!detail) return res.json(404, { error: 'Project not found' })
    res.json(200, { project: detail, stages: projects.PROJECT_STAGES })
  })

  // File tree
  router.get('/api/pipeline/projects/:id/files', (req, res) => {
    const tree = projects.getProjectFileTree(req.params.id)
    if (!tree) return res.json(404, { error: 'Project directory not found' })
    res.json(200, { tree })
  })

  // File content
  router.get('/api/pipeline/projects/:id/file-content', (req, res) => {
    const filePath = req.query.path
    if (!filePath) return res.json(400, { error: 'Missing path parameter' })
    const result = projects.getProjectFileContent(req.params.id, filePath)
    if (!result) return res.json(404, { error: 'File not found' })
    res.json(200, result)
  })

  // Docs folder listing (reports / qa / smoke-reports)
  router.get('/api/pipeline/projects/:id/docs/list', (req, res) => {
    const folder = req.query.folder
    if (!folder) return res.json(400, { error: 'Missing folder parameter' })
    const files = projects.listProjectDocsFolder(req.params.id, folder)
    if (files === null) return res.json(400, { error: 'Invalid folder or project not found' })
    res.json(200, { files })
  })

  // Update project
  router.patch('/api/pipeline/projects/:id', (req, res) => {
    const project = projects.updateProject(req.params.id, req.body)
    if (!project) return res.json(404, { error: 'Project not found' })
    res.json(200, { project })
  })

  // Stage settings
  router.get('/api/pipeline/projects/:id/stage-settings', (req, res) => {
    res.json(200, { settings: stageSettings.getStageSettings(req.params.id) })
  })

  router.put('/api/pipeline/projects/:id/stage-settings', (req, res) => {
    const settings = stageSettings.updateStageSettings(req.params.id, req.body.settings || req.body)
    res.json(200, { settings })
  })

  // Build engine
  router.get('/api/pipeline/projects/:id/build-engine', (req, res) => {
    const result = getBuildEngine(req.params.id)
    res.json(200, { engine: result.build_engine, default_model: result.default_model })
  })

  router.put('/api/pipeline/projects/:id/build-engine', (req, res) => {
    if (!req.body.engine && req.body.default_model === undefined) return res.json(400, { error: 'engine or default_model required' })
    try {
      const result = setBuildEngine(req.params.id, { engine: req.body.engine, default_model: req.body.default_model })
      res.json(200, { engine: result.build_engine, default_model: result.default_model })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Execution settings
  router.get('/api/pipeline/projects/:id/execution-settings', (req, res) => {
    res.json(200, { settings: stageSettings.getExecutionSettings(req.params.id) })
  })

  router.put('/api/pipeline/projects/:id/execution-settings', (req, res) => {
    const settings = stageSettings.updateExecutionSettings(req.params.id, req.body)
    res.json(200, { settings })
  })

  // Engine models
  router.get('/api/engines/models', async (req, res) => {
    await fetchCursorModels()
    res.json(200, { engines: {
      'openclaw': ENGINE_MODELS['openclaw'],
      'claude-code': ENGINE_MODELS['claude-code'],
      'codex': ENGINE_MODELS['codex'],
      'cursor': ENGINE_MODELS['cursor'],
    }})
  })

  // Project analytics
  router.get('/api/pipeline/projects/:id/analytics', (req, res) => {
    res.json(200, projects.getProjectAnalytics(req.params.id))
  })

  // Project review (get)
  router.get('/api/pipeline/projects/:id/review', (req, res) => {
    res.json(200, { review: projects.getProjectReview(req.params.id) })
  })

  // Dex review (trigger)
  router.post('/api/pipeline/projects/:id/dex-review', async (req, res) => {
    try {
      const review = await runDexReview(req.params.id)
      res.json(200, { review })
    } catch (err) {
      console.error('[DexReview] Error:', err.message)
      res.json(err.message === 'Project not found' ? 404 : 500, { error: err.message })
    }
  })

  // Return to ideas
  router.post('/api/pipeline/projects/:id/return-to-ideas', (req, res) => {
    const result = projects.returnToIdeas(req.params.id)
    res.json(result.ok ? 200 : 400, result)
  })

  // Archive project
  router.post('/api/pipeline/projects/:id/archive', (req, res) => {
    const result = projects.archiveProject(req.params.id)
    res.json(result.ok ? 200 : 400, result)
  })

  // Unarchive project
  router.post('/api/pipeline/projects/:id/unarchive', (req, res) => {
    const result = projects.unarchiveProject(req.params.id)
    res.json(result.ok ? 200 : 400, result)
  })

  // ── Workflow presets (Phase 2 P2b) ──────────────────────────────────────
  //
  // GET exposes the 4 locked bundles so the preview-diff modal can render
  // what will change before CEO confirms. Mirrors the dex_settings page
  // exposure pattern — no auth beyond the shared pipeline route surface.
  router.get('/api/pipeline/workflow-presets', (_req, res) => {
    res.json(200, { presets: workflowPresets.getPresets() })
  })

  // POST applies a named preset. Response is always 200 when the preset
  // name is valid — body.partial=true signals partial-apply. Keeps the
  // client's fetchJson 2xx-is-success contract clean.
  router.post('/api/pipeline/projects/:id/apply-preset', (req, res) => {
    const preset = req.body?.preset
    if (!preset) return res.json(400, { error: 'preset required' })
    try {
      const result = workflowPresets.applyPreset(req.params.id, preset)
      res.json(200, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Delete project permanently. Accepts options via query string so the
  // request stays a plain DELETE (simpler for clients that can't send a body):
  //   ?keep_folder=true  — DB-only delete, preserve on-disk project directory
  //   ?force=true        — bypass running-task block (UI does a two-step confirm)
  router.delete('/api/pipeline/projects/:id/delete', (req, res) => {
    const keepFolder = req.query?.keep_folder === 'true'
    const force = req.query?.force === 'true'
    const result = projects.deleteProject(req.params.id, { keepFolder, force })
    res.json(result.ok ? 200 : 400, result)
  })

  // Update published URL
  router.put('/api/pipeline/projects/:id/published-url', (req, res) => {
    const result = projects.updatePublishedUrl(req.params.id, req.body.url)
    if (!result) return res.json(404, { error: 'Project not found' })
    res.json(200, { project: result })
  })
}
