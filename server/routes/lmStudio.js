/**
 * LM Studio management routes.
 * Provides API endpoints for listing, loading (with exclusive unload-first),
 * and configuring LM Studio models via the v1 REST API,
 * and syncing active model config to OpenClaw files.
 * @module server/routes/lmStudio
 */

import {
  listModels,
  getLoadedInstances,
  loadModelExclusive,
  syncModelToOcConfig,
  clearOcLmStudioProvider,
  getLmStudioSettings,
} from '../services/lmStudioService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {

  // ─── GET /api/lm-studio/settings ────────────────────────────────────────
  router.get('/api/lm-studio/settings', (req, res) => {
    try {
      const settings = getLmStudioSettings()
      res.json(200, settings)
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── GET /api/lm-studio/models ─────────────────────────────────────────
  // Returns all models with loaded_instances info for the UI.
  router.get('/api/lm-studio/models', async (req, res) => {
    const host = req.query.host
    const port = parseInt(req.query.port, 10)
    if (!host || !port) {
      return res.json(400, { error: 'host and port query params required' })
    }
    try {
      const models = await listModels(host, port)
      const loadedInstances = getLoadedInstances(models)
      res.json(200, { models, loadedInstances })
    } catch (err) {
      res.json(502, { error: `Cannot reach LM Studio at ${host}:${port}: ${err.message}` })
    }
  })

  // ─── POST /api/lm-studio/load ──────────────────────────────────────────
  // Loads a model in LM Studio using the v1 REST API.
  // Enforces single-active-model: unloads ALL currently loaded instances first,
  // then loads the requested model with config.
  // Also syncs the model config to both OC files.
  router.post('/api/lm-studio/load', async (req, res) => {
    const {
      host, port, modelId, name,
      contextLength, maxTokens,
      evalBatchSize, flashAttention, kvCacheOffloadToGpu,
    } = req.body

    if (!host || !port || !modelId) {
      return res.json(400, { error: 'host, port, and modelId are required' })
    }

    try {
      // Exclusive load: unload all → load target → verify
      const result = await loadModelExclusive(host, port, modelId, {
        contextLength: contextLength || undefined,
        evalBatchSize: evalBatchSize || undefined,
        flashAttention: flashAttention != null ? flashAttention : undefined,
        kvCacheOffloadToGpu: kvCacheOffloadToGpu != null ? kvCacheOffloadToGpu : undefined,
      })

      // Sync to OC config files
      const friendlyName = name || modelId
      const ctxLen = contextLength || 32768
      const maxTok = maxTokens || 4096

      const syncResult = syncModelToOcConfig({
        modelId,
        name: friendlyName,
        contextWindow: ctxLen,
        maxTokens: maxTok,
        host,
        port,
      })

      res.json(200, {
        ok: true,
        loadResult: result.loadResult,
        unloaded: result.unloaded,
        alreadyLoaded: result.alreadyLoaded,
        loadedInstances: result.loadedInstances,
        synced: syncResult,
      })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── PUT /api/lm-studio/settings ───────────────────────────────────────
  // Saves OC-only settings (context length, max tokens) without touching LM Studio.
  router.put('/api/lm-studio/settings', async (req, res) => {
    const { host, port, modelId, name, contextLength, maxTokens } = req.body
    if (!host || !port) {
      return res.json(400, { error: 'host and port are required' })
    }

    try {
      if (modelId) {
        const syncResult = syncModelToOcConfig({
          modelId,
          name: name || modelId,
          contextWindow: contextLength || 32768,
          maxTokens: maxTokens || 4096,
          host,
          port,
        })
        return res.json(200, { ok: true, synced: syncResult })
      }

      const settings = getLmStudioSettings()
      res.json(200, { ok: true, settings })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── POST /api/lm-studio/clear-provider ────────────────────────────────
  // Remove the lm-studio provider entirely from openclaw.json + models.json.
  router.post('/api/lm-studio/clear-provider', (req, res) => {
    try {
      const result = clearOcLmStudioProvider()
      res.json(200, { ok: true, ...result })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })
}
