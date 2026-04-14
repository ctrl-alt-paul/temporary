/**
 * Ollama management routes.
 * Provides API endpoints for listing, loading (with exclusive unload-first),
 * pulling, deleting, and configuring Ollama models via the native API,
 * and syncing active model config to OpenClaw files.
 * @module server/routes/ollama
 */

import {
  listModels,
  listRunningModels,
  getVersion,
  showModel,
  loadModelExclusive,
  unloadModel,
  deleteModel,
  pullModel,
  syncModelToOcConfig,
  clearOcOllamaProvider,
  getOllamaSettings,
} from '../services/ollamaService.js'
import { searchCatalog, getModelMeta } from '../services/ollamaCatalogService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {

  // ─── GET /api/ollama/settings ──────────────────────────────────────────────
  router.get('/api/ollama/settings', (req, res) => {
    try {
      const settings = getOllamaSettings()
      res.json(200, settings)
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── PUT /api/ollama/settings ──────────────────────────────────────────────
  // Saves OC-only settings (context length, max tokens) without touching Ollama.
  router.put('/api/ollama/settings', async (req, res) => {
    const { host, port, modelId, name, contextLength, maxTokens } = req.body
    if (!host || !port) {
      return res.json(400, { error: 'host and port are required' })
    }

    try {
      if (modelId) {
        const syncResult = syncModelToOcConfig({
          modelId,
          name: name || modelId,
          contextWindow: contextLength || 100000,
          maxTokens: maxTokens || 16000,
          host,
          port,
        })
        return res.json(200, { ok: true, synced: syncResult })
      }

      const settings = getOllamaSettings()
      res.json(200, { ok: true, settings })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── GET /api/ollama/models ────────────────────────────────────────────────
  router.get('/api/ollama/models', async (req, res) => {
    const host = req.query.host
    const port = parseInt(req.query.port, 10)
    if (!host || !port) {
      return res.json(400, { error: 'host and port query params required' })
    }
    try {
      const models = await listModels(host, port)
      res.json(200, { models })
    } catch (err) {
      res.json(502, { error: `Cannot reach Ollama at ${host}:${port}: ${err.message}` })
    }
  })

  // ─── GET /api/ollama/running ───────────────────────────────────────────────
  router.get('/api/ollama/running', async (req, res) => {
    const host = req.query.host
    const port = parseInt(req.query.port, 10)
    if (!host || !port) {
      return res.json(400, { error: 'host and port query params required' })
    }
    try {
      const running = await listRunningModels(host, port)
      res.json(200, { models: running })
    } catch (err) {
      res.json(502, { error: `Cannot reach Ollama at ${host}:${port}: ${err.message}` })
    }
  })

  // ─── GET /api/ollama/version ───────────────────────────────────────────────
  router.get('/api/ollama/version', async (req, res) => {
    const host = req.query.host
    const port = parseInt(req.query.port, 10)
    if (!host || !port) {
      return res.json(400, { error: 'host and port query params required' })
    }
    try {
      const version = await getVersion(host, port)
      res.json(200, { version })
    } catch (err) {
      res.json(502, { error: `Cannot reach Ollama at ${host}:${port}: ${err.message}` })
    }
  })

  // ─── POST /api/ollama/show ─────────────────────────────────────────────────
  router.post('/api/ollama/show', async (req, res) => {
    const { host, port, model } = req.body
    if (!host || !port || !model) {
      return res.json(400, { error: 'host, port, and model are required' })
    }
    try {
      const result = await showModel(host, port, model)
      res.json(200, result)
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── POST /api/ollama/load ─────────────────────────────────────────────────
  // Exclusive load: unloads all running LLMs, loads target with runtime settings,
  // then syncs to OC config.
  router.post('/api/ollama/load', async (req, res) => {
    const {
      host, port, model, name,
      contextLength, maxTokens,
      numThread, numGpu, keepAlive,
    } = req.body

    if (!host || !port || !model) {
      return res.json(400, { error: 'host, port, and model are required' })
    }

    try {
      const result = await loadModelExclusive(host, port, model, {
        keepAlive: keepAlive || '30m',
        numCtx: contextLength || undefined,
        numPredict: maxTokens || undefined,
        numThread: numThread || undefined,
        numGpu: numGpu != null ? numGpu : undefined,
      })

      // Sync to OC config
      const syncResult = syncModelToOcConfig({
        modelId: model,
        name: name || model,
        contextWindow: contextLength || 100000,
        maxTokens: maxTokens || 16000,
        host,
        port,
      })

      res.json(200, {
        ok: true,
        loadResult: result.loadResult,
        unloaded: result.unloaded,
        runningModels: result.runningModels,
        synced: syncResult,
      })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── POST /api/ollama/unload ───────────────────────────────────────────────
  // Unloads the model from Ollama (if running locally) AND clears the OpenClaw
  // provider sync. For cloud models, only the OC sync is cleared since they
  // don't consume local resources.
  router.post('/api/ollama/unload', async (req, res) => {
    const { host, port, model, clearSync } = req.body
    if (!host || !port || !model) {
      return res.json(400, { error: 'host, port, and model are required' })
    }
    try {
      const isCloud = /-cloud$/i.test(model)
      if (!isCloud) {
        try {
          await unloadModel(host, port, model)
        } catch (unloadErr) {
          // If it was already unloaded, continue to the sync clear
          if (clearSync !== true) throw unloadErr
        }
      }
      if (clearSync) {
        clearOcOllamaProvider()
      }
      res.json(200, { ok: true, isCloud, cleared: !!clearSync })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── POST /api/ollama/pull ─────────────────────────────────────────────────
  // Pulls a model. Streams progress as newline-delimited JSON if Accept includes text/event-stream.
  router.post('/api/ollama/pull', async (req, res) => {
    const { host, port, model } = req.body
    if (!host || !port || !model) {
      return res.json(400, { error: 'host, port, and model are required' })
    }

    const wantsStream = (req.headers.accept || '').includes('text/event-stream')

    // Forward client disconnect to the upstream Ollama pull — aborting stops
    // the download on the Ollama host. Partial blobs remain on disk (Ollama
    // has no API for cleaning them; they persist for a future resumed pull).
    const controller = new AbortController()
    req.on('close', () => {
      if (!res.writableEnded) controller.abort()
    })

    try {
      if (wantsStream) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        })
        await pullModel(host, port, model, (progress) => {
          res.write(`data: ${JSON.stringify(progress)}\n\n`)
        }, controller.signal)
        res.write('data: [DONE]\n\n')
        res.end()
      } else {
        const result = await pullModel(host, port, model, undefined, controller.signal)
        res.json(200, { ok: true, result })
      }
    } catch (err) {
      const aborted = err.name === 'AbortError' || controller.signal.aborted
      if (wantsStream) {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ error: aborted ? 'cancelled' : err.message })}\n\n`)
          res.end()
        }
      } else if (!aborted) {
        res.json(500, { error: err.message })
      }
    }
  })

  // ─── POST /api/ollama/clear-provider ──────────────────────────────────────
  // Remove the ollama provider entirely from openclaw.json + models.json.
  router.post('/api/ollama/clear-provider', (req, res) => {
    try {
      const result = clearOcOllamaProvider()
      res.json(200, { ok: true, ...result })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // ─── GET /api/ollama/capabilities ──────────────────────────────────────────
  // Look up a model's capabilities (e.g. tools, vision, thinking, embedding).
  // Source priority:
  //   1. If host+port given, try /api/show on the live Ollama (authoritative for pulled models)
  //   2. Fall back to scraping ollama.com/library/<model-root> (works pre-pull)
  router.get('/api/ollama/capabilities', async (req, res) => {
    const model = req.query.model
    const host = req.query.host
    const port = parseInt(req.query.port, 10)
    if (!model) return res.json(400, { error: 'model query param required' })

    let capabilities = null
    let source = 'catalog'

    if (host && port) {
      try {
        const showRes = await fetch(`http://${host}:${port}/api/show`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model }),
        })
        if (showRes.ok) {
          const data = await showRes.json()
          if (Array.isArray(data.capabilities)) {
            capabilities = data.capabilities
            source = 'show'
          }
        }
      } catch { /* fall through to catalog */ }
    }

    if (capabilities == null) {
      // Strip tag suffix (e.g. "gemma3:27b-cloud" → "gemma3") to hit the library root page
      const root = String(model).split(':')[0].replace(/^hf\.co\//i, '')
      try {
        const meta = await getModelMeta(root)
        capabilities = meta.capabilities
      } catch {
        capabilities = []
      }
    }

    res.json(200, { model, capabilities, source })
  })

  // ─── GET /api/ollama/catalog ───────────────────────────────────────────────
  // Browse/search the Ollama model library (scrapes ollama.com).
  // Returns models with their variants (tags + sizes) grouped by model name.
  router.get('/api/ollama/catalog', async (req, res) => {
    const q = req.query.q || ''
    try {
      const results = await searchCatalog(q)
      res.json(200, { results })
    } catch (err) {
      res.json(502, { error: `Failed to fetch catalog: ${err.message}` })
    }
  })

  // ─── DELETE /api/ollama/model ──────────────────────────────────────────────
  router.delete('/api/ollama/model', async (req, res) => {
    const { host, port, model } = req.body
    if (!host || !port || !model) {
      return res.json(400, { error: 'host, port, and model are required' })
    }
    try {
      await deleteModel(host, port, model)
      res.json(200, { ok: true })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })
}
