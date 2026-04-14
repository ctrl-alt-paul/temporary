/**
 * Ollama management service.
 * Handles remote Ollama model listing, exclusive loading (single-active-LLM),
 * runtime settings passthrough, and OpenClaw config sync via the native Ollama API.
 * @module server/services/ollamaService
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

let OC_CONFIG_PATH = join(homedir(), '.openclaw', 'openclaw.json')
let OC_MODELS_PATH = join(homedir(), '.openclaw', 'agents', 'main', 'agent', 'models.json')
const PROVIDER_KEY = 'ollama'

/** Override file paths (for testing). */
export function _setPaths(configPath, modelsPath) {
  OC_CONFIG_PATH = configPath
  OC_MODELS_PATH = modelsPath
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Build the base URL for the native Ollama API.
 * @param {string} host
 * @param {number} port
 * @returns {string}
 */
function baseUrl(host, port) {
  return `http://${host}:${port}`
}

/**
 * Build runtime options object from PS settings.
 * Only includes keys that have defined values.
 * @param {{ numCtx?: number, numPredict?: number, numThread?: number, numGpu?: number }} runtime
 * @returns {object}
 */
function buildOptions(runtime = {}) {
  const opts = {}
  if (runtime.numCtx != null) opts.num_ctx = runtime.numCtx
  if (runtime.numPredict != null) opts.num_predict = runtime.numPredict
  if (runtime.numThread != null) opts.num_thread = runtime.numThread
  if (runtime.numGpu != null) opts.num_gpu = runtime.numGpu
  return opts
}

// ─── Discovery ────────────────────────────────────────────────────────────────

/**
 * List all installed models from Ollama.
 * GET /api/tags
 *
 * @param {string} host
 * @param {number} port
 * @returns {Promise<Array<object>>}
 */
export async function listModels(host, port) {
  const res = await fetch(`${baseUrl(host, port)}/api/tags`)
  if (!res.ok) throw new Error(`Ollama API error: ${res.status}`)
  const data = await res.json()
  const rawModels = data.models || []
  return rawModels.map((m) => ({
    name: m.name || m.model,
    model: m.model || m.name,
    size: m.size,
    digest: m.digest,
    modified_at: m.modified_at,
    family: m.details?.family,
    families: m.details?.families,
    parameter_size: m.details?.parameter_size,
    quantization_level: m.details?.quantization_level,
    format: m.details?.format,
  }))
}

/**
 * List currently running models from Ollama.
 * GET /api/ps
 *
 * @param {string} host
 * @param {number} port
 * @returns {Promise<Array<object>>}
 */
export async function listRunningModels(host, port) {
  const res = await fetch(`${baseUrl(host, port)}/api/ps`)
  if (!res.ok) throw new Error(`Ollama API error: ${res.status}`)
  const data = await res.json()
  const rawModels = data.models || []
  return rawModels.map((m) => ({
    name: m.name || m.model,
    model: m.model || m.name,
    size: m.size,
    digest: m.digest,
    size_vram: m.size_vram,
    expires_at: m.expires_at,
  }))
}

/**
 * Get Ollama server version.
 * GET /api/version
 *
 * @param {string} host
 * @param {number} port
 * @returns {Promise<string>}
 */
export async function getVersion(host, port) {
  const res = await fetch(`${baseUrl(host, port)}/api/version`)
  if (!res.ok) throw new Error(`Ollama API error: ${res.status}`)
  const data = await res.json()
  return data.version || 'unknown'
}

/**
 * Show model details (Modelfile, parameters, template, etc.).
 * POST /api/show
 *
 * @param {string} host
 * @param {number} port
 * @param {string} model
 * @returns {Promise<object>}
 */
export async function showModel(host, port, model) {
  const res = await fetch(`${baseUrl(host, port)}/api/show`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  })
  if (!res.ok) throw new Error(`Failed to show model ${model}: ${res.status}`)
  return res.json()
}

// ─── Runtime Control ──────────────────────────────────────────────────────────

/**
 * Unload a model from Ollama by sending keep_alive: 0.
 * POST /api/chat with empty messages and keep_alive 0.
 *
 * @param {string} host
 * @param {number} port
 * @param {string} model
 */
export async function unloadModel(host, port, model) {
  const res = await fetch(`${baseUrl(host, port)}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [], keep_alive: 0 }),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to unload model ${model}: ${err}`)
  }
  return res.json()
}

/**
 * Load a model with runtime settings by sending an empty chat request.
 * This preloads the model into memory with the specified options.
 *
 * @param {string} host
 * @param {number} port
 * @param {string} model
 * @param {{ keepAlive?: string, numCtx?: number, numPredict?: number, numThread?: number, numGpu?: number }} runtime
 */
export async function loadModel(host, port, model, runtime = {}) {
  const body = {
    model,
    messages: [],
    keep_alive: runtime.keepAlive || '30m',
    options: buildOptions(runtime),
  }
  const res = await fetch(`${baseUrl(host, port)}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to load model ${model}: ${err}`)
  }
  return res.json()
}

/**
 * Detect whether a model name refers to an Ollama cloud model.
 * Cloud models end with `-cloud` (e.g. `gpt-oss:120b-cloud`, `gemma4:31b-cloud`)
 * and run on Ollama's servers — they never appear in /api/ps.
 * @param {string} modelName
 * @returns {boolean}
 */
function isCloudModel(modelName) {
  return /-cloud$/i.test(modelName || '')
}

/**
 * Enforce single-active-LLM: unload all running LLMs, then load the target.
 * Cloud models are handled differently — they don't consume local resources,
 * don't appear in /api/ps, and don't need exclusive unloading.
 *
 * Steps (local models):
 *   1. List running models via /api/ps
 *   2. Unload every running LLM
 *   3. Load target model with runtime settings
 *   4. Verify target is running
 *
 * Steps (cloud models):
 *   1. Send a load request to warm up the cloud session (best-effort)
 *   2. Skip unloading and verification (cloud models don't show in /api/ps)
 *
 * @param {string} host
 * @param {number} port
 * @param {string} targetModel
 * @param {{ keepAlive?: string, numCtx?: number, numPredict?: number, numThread?: number, numGpu?: number }} runtime
 * @returns {Promise<{ loadResult: object, unloaded: string[], runningModels: Array, isCloud: boolean }>}
 */
export async function loadModelExclusive(host, port, targetModel, runtime = {}) {
  const cloud = isCloudModel(targetModel)

  // Cloud models: no-op locally. Cloud sessions don't need warming up, and
  // num_thread/num_gpu/keep_alive are meaningless since the model runs on
  // Ollama's servers. Only the OC config sync (handled by the caller) matters.
  if (cloud) {
    return {
      loadResult: { status: 'cloud', skipped: true },
      unloaded: [],
      runningModels: [],
      isCloud: true,
    }
  }

  // Local models: existing exclusive-load flow
  const running = await listRunningModels(host, port)
  const unloaded = []
  for (const m of running) {
    await unloadModel(host, port, m.name)
    unloaded.push(m.name)
  }

  const loadResult = await loadModel(host, port, targetModel, runtime)

  const verifyRunning = await listRunningModels(host, port)
  const targetLoaded = verifyRunning.some((m) => m.name === targetModel)

  if (!targetLoaded) {
    throw new Error(
      `Model ${targetModel} was loaded but verification failed — not found in running models`
    )
  }

  return { loadResult, unloaded, runningModels: verifyRunning, isCloud: false }
}

// ─── Library Actions ──────────────────────────────────────────────────────────

/**
 * Pull a model from the Ollama registry. Streams progress.
 * POST /api/pull
 *
 * @param {string} host
 * @param {number} port
 * @param {string} model
 * @param {(progress: object) => void} [onProgress] - called for each streamed progress line
 * @param {AbortSignal} [signal] - aborting the signal closes the upstream connection, cancelling the pull
 * @returns {Promise<{ status: string }>}
 */
export async function pullModel(host, port, model, onProgress, signal) {
  const res = await fetch(`${baseUrl(host, port)}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: !!onProgress }),
    signal,
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to pull model ${model}: ${err}`)
  }

  if (!onProgress) {
    return res.json()
  }

  // Stream progress lines (newline-delimited JSON)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let lastStatus = { status: 'unknown' }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const parsed = JSON.parse(line)
        lastStatus = parsed
        onProgress(parsed)
      } catch { /* skip malformed lines */ }
    }
  }

  return lastStatus
}

/**
 * Delete a model from Ollama.
 * DELETE /api/delete
 *
 * @param {string} host
 * @param {number} port
 * @param {string} model
 */
export async function deleteModel(host, port, model) {
  const res = await fetch(`${baseUrl(host, port)}/api/delete`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to delete model ${model}: ${err}`)
  }
  return { ok: true }
}

// ─── OpenClaw Config Sync ─────────────────────────────────────────────────────

/** Read a JSON file safely. */
function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return {}
  }
}

/** Write JSON to a file. */
function writeJson(filePath, data) {
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

/**
 * Read the current ollama provider config from openclaw.json.
 */
export function readOcOllamaProvider() {
  const config = readJsonSafe(OC_CONFIG_PATH)
  return config?.models?.providers?.[PROVIDER_KEY] || null
}

/**
 * Remove the ollama provider from both OC config files.
 * Used when the user wants to clear their synced model (e.g. switch providers
 * or stop using a cloud model for OpenClaw).
 */
export function clearOcOllamaProvider() {
  // --- openclaw.json ---
  const ocConfig = readJsonSafe(OC_CONFIG_PATH)
  if (ocConfig?.models?.providers?.[PROVIDER_KEY]) {
    delete ocConfig.models.providers[PROVIDER_KEY]
  }
  if (ocConfig?.agents?.defaults?.models) {
    const defaultModels = ocConfig.agents.defaults.models
    for (const key of Object.keys(defaultModels)) {
      if (key.startsWith(`${PROVIDER_KEY}/`)) {
        delete defaultModels[key]
      }
    }
  }
  writeJson(OC_CONFIG_PATH, ocConfig)

  // --- models.json ---
  const modelsConfig = readJsonSafe(OC_MODELS_PATH)
  if (modelsConfig?.providers?.[PROVIDER_KEY]) {
    delete modelsConfig.providers[PROVIDER_KEY]
  }
  writeJson(OC_MODELS_PATH, modelsConfig)

  return { cleared: true }
}

/**
 * Sync the active Ollama model into both OC config files.
 * Uses the /v1 OpenAI-compatible endpoint as the base URL.
 *
 * @param {{
 *   modelId: string,
 *   name: string,
 *   contextWindow: number,
 *   maxTokens: number,
 *   host: string,
 *   port: number
 * }} params
 */
export function syncModelToOcConfig({ modelId, name, contextWindow, maxTokens, host, port }) {
  const syncBaseUrl = `http://${host}:${port}/v1`

  const modelEntry = {
    id: modelId,
    name,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens,
  }

  // --- Patch openclaw.json ---
  const ocConfig = readJsonSafe(OC_CONFIG_PATH)
  if (!ocConfig.models) ocConfig.models = { mode: 'merge', providers: {} }
  if (!ocConfig.models.providers) ocConfig.models.providers = {}

  const existingOcProv = ocConfig.models.providers[PROVIDER_KEY] || {}
  ocConfig.models.providers[PROVIDER_KEY] = {
    ...existingOcProv,
    baseUrl: syncBaseUrl,
    api: existingOcProv.api || 'openai-completions',
    authHeader: existingOcProv.authHeader ?? false,
    models: [modelEntry],
  }

  // Update agent defaults model reference — create path if missing so a fresh
  // config (without an existing agents section) still gets the default wired up.
  if (!ocConfig.agents) ocConfig.agents = {}
  if (!ocConfig.agents.defaults) ocConfig.agents.defaults = {}
  if (!ocConfig.agents.defaults.models) ocConfig.agents.defaults.models = {}
  const defaultModels = ocConfig.agents.defaults.models
  for (const key of Object.keys(defaultModels)) {
    if (key.startsWith(`${PROVIDER_KEY}/`)) {
      delete defaultModels[key]
    }
  }
  defaultModels[`${PROVIDER_KEY}/${modelId}`] = {}

  writeJson(OC_CONFIG_PATH, ocConfig)

  // --- Patch models.json ---
  const modelsConfig = readJsonSafe(OC_MODELS_PATH)
  if (!modelsConfig.providers) modelsConfig.providers = {}

  const existingModelsProv = modelsConfig.providers[PROVIDER_KEY] || {}
  modelsConfig.providers[PROVIDER_KEY] = {
    ...existingModelsProv,
    baseUrl: syncBaseUrl,
    api: existingModelsProv.api || 'openai-completions',
    authHeader: existingModelsProv.authHeader ?? false,
    models: [modelEntry],
  }

  writeJson(OC_MODELS_PATH, modelsConfig)

  return { modelEntry, baseUrl: syncBaseUrl }
}

// ─── Settings Persistence ─────────────────────────────────────────────────────

/**
 * Read current Ollama settings from OC config.
 * Falls back to sensible defaults.
 */
export function getOllamaSettings() {
  const ocProv = readOcOllamaProvider()
  let host = '192.168.1.10'
  let port = 11434

  if (ocProv?.baseUrl) {
    try {
      const u = new URL(ocProv.baseUrl)
      host = u.hostname
      port = parseInt(u.port, 10) || 11434
    } catch { /* keep defaults */ }
  }

  const firstModel = ocProv?.models?.[0]

  return {
    host,
    port,
    // ID of the model currently synced to OpenClaw config (may be null).
    // This is the "active for OC" model — distinct from locally-running models.
    activeModelId: firstModel?.id || null,
    activeModelName: firstModel?.name || null,
    contextLength: firstModel?.contextWindow ?? 100000,
    maxTokens: firstModel?.maxTokens ?? 16000,
    numThread: 16,
    numGpu: 99,
    keepAlive: '30m',
  }
}
