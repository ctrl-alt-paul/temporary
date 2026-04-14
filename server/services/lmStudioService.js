/**
 * LM Studio management service.
 * Handles remote LMS model listing, loading (with unload-first enforcement),
 * and OpenClaw config sync via the LM Studio v1 REST API.
 * @module server/services/lmStudioService
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

let OC_CONFIG_PATH = join(homedir(), '.openclaw', 'openclaw.json')
let OC_MODELS_PATH = join(homedir(), '.openclaw', 'agents', 'main', 'agent', 'models.json')
const PROVIDER_KEY = 'lm-studio'

/** Override file paths (for testing). */
export function _setPaths(configPath, modelsPath) {
  OC_CONFIG_PATH = configPath
  OC_MODELS_PATH = modelsPath
}

// ─── LM Studio v1 REST API ────────────────────────────────────────────────

/**
 * List all models from the LM Studio v1 REST API.
 * Returns the full model list including any loaded_instances with their config.
 *
 * GET /api/v1/models
 * Response shape: { models: [ { key, display_name, type, max_context_length, architecture, quantization, loaded_instances: [...] } ] }
 *
 * @param {string} host
 * @param {number} port
 * @returns {Promise<Array<object>>}
 */
export async function listModels(host, port) {
  const res = await fetch(`http://${host}:${port}/api/v1/models`)
  if (!res.ok) throw new Error(`LM Studio API error: ${res.status}`)
  const data = await res.json()
  const rawModels = data.models || []
  return rawModels.map((model) => ({
    id: model.key || model.id,
    name: model.display_name || model.name || model.key || model.id,
    type: model.type === 'embedding' ? 'embeddings' : (model.type || 'llm'),
    max_context_length: model.max_context_length,
    arch: model.architecture || model.arch,
    quantization: model.quantization?.name || model.quantization || undefined,
    publisher: model.publisher,
    capabilities: model.capabilities
      ? Object.entries(model.capabilities)
          .filter(([, value]) => value === true)
          .map(([key]) => key)
      : [],
    loaded_instances: (model.loaded_instances || []).map((inst) => ({
      instance_id: inst.id || inst.instance_id,
      config: inst.config || {},
    })),
  }))
}

/**
 * Extract all currently loaded instances from the model list.
 * Each loaded instance has an instance_id and belongs to a parent model.
 *
 * @param {Array<object>} models - result from listModels()
 * @returns {Array<{ instanceId: string, modelId: string, config: object }>}
 */
export function getLoadedInstances(models) {
  const instances = []
  for (const model of models) {
    if (model.loaded_instances && model.loaded_instances.length > 0) {
      for (const inst of model.loaded_instances) {
        instances.push({
          instanceId: inst.instance_id,
          modelId: model.id,
          config: inst.config || {},
        })
      }
    }
  }
  return instances
}

/**
 * Unload a specific loaded model instance via the LM Studio v1 REST API.
 *
 * POST /api/v1/models/unload
 * Body: { instance_id: "<loaded instance id>" }
 *
 * @param {string} host
 * @param {number} port
 * @param {string} instanceId
 */
export async function unloadModel(host, port, instanceId) {
  const res = await fetch(`http://${host}:${port}/api/v1/models/unload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ instance_id: instanceId }),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to unload instance ${instanceId}: ${err}`)
  }
  return res.json()
}

/**
 * Load a model via the LM Studio v1 REST API with optional config.
 *
 * POST /api/v1/models/load
 * Body supports: model, context_length, eval_batch_size, flash_attention,
 *   offload_kv_cache_to_gpu, echo_load_config
 *
 * NOTE: LM Studio v1 REST load does NOT support custom identifier.
 *
 * @param {string} host
 * @param {number} port
 * @param {string} modelId
 * @param {{ contextLength?: number, evalBatchSize?: number, flashAttention?: boolean, kvCacheOffloadToGpu?: boolean }} [opts]
 * @returns {Promise<object>} load response (includes load config when echo_load_config is true)
 */
export async function loadModel(host, port, modelId, opts = {}) {
  const body = {
    model: modelId,
    echo_load_config: true,
  }

  if (opts.contextLength != null) body.context_length = opts.contextLength
  if (opts.evalBatchSize != null) body.eval_batch_size = opts.evalBatchSize
  if (opts.flashAttention != null) body.flash_attention = opts.flashAttention
  if (opts.kvCacheOffloadToGpu != null) body.offload_kv_cache_to_gpu = opts.kvCacheOffloadToGpu

  const res = await fetch(`http://${host}:${port}/api/v1/models/load`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to load model ${modelId}: ${err}`)
  }
  return res.json()
}

/**
 * Enforce single-active-model: unload all currently loaded instances, then load the target.
 * Steps:
 *   1. GET /api/v1/models to discover loaded instances
 *   2. Unload every loaded instance that is not our target
 *   3. If target is already loaded, skip load (return existing info)
 *   4. Otherwise, load the target model with config
 *   5. Verify the target is loaded
 *
 * @param {string} host
 * @param {number} port
 * @param {string} targetModelId
 * @param {{ contextLength?: number, evalBatchSize?: number, flashAttention?: boolean, kvCacheOffloadToGpu?: boolean }} [opts]
 * @returns {Promise<{ loadResult: object|null, unloaded: string[], alreadyLoaded: boolean, loadedInstances: Array }>}
 */
export async function loadModelExclusive(host, port, targetModelId, opts = {}) {
  // 1. Discover current state
  const models = await listModels(host, port)
  const loadedInstances = getLoadedInstances(models)

  // 2. Unload all instances that are NOT the target model
  const unloaded = []
  let targetAlreadyLoaded = false

  for (const inst of loadedInstances) {
    if (inst.modelId === targetModelId) {
      targetAlreadyLoaded = true
      // Unload it too — we want to reload with potentially new config
      // (LMS doesn't support config changes on an already-loaded model)
    }
  }

  // Unload ALL currently loaded instances to ensure clean slate
  for (const inst of loadedInstances) {
    await unloadModel(host, port, inst.instanceId)
    unloaded.push(inst.instanceId)
  }

  // 3. Load the target model
  const loadResult = await loadModel(host, port, targetModelId, opts)

  // 4. Verify: re-list and check target is loaded
  const verifyModels = await listModels(host, port)
  const verifyInstances = getLoadedInstances(verifyModels)
  const targetLoaded = verifyInstances.some(i => i.modelId === targetModelId)

  if (!targetLoaded) {
    throw new Error(`Model ${targetModelId} was loaded but verification failed — not found in loaded instances`)
  }

  return {
    loadResult,
    unloaded,
    alreadyLoaded: targetAlreadyLoaded && unloaded.length === 1,
    loadedInstances: verifyInstances,
  }
}

// ─── OpenClaw Config Sync ───────────────────────────────────────────────────

/**
 * Read a JSON file safely.
 * @param {string} filePath
 * @returns {object}
 */
function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return {}
  }
}

/**
 * Write JSON to a file.
 * @param {string} filePath
 * @param {object} data
 */
function writeJson(filePath, data) {
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

/**
 * Read the current lm-studio provider config from openclaw.json.
 */
export function readOcLmStudioProvider() {
  const config = readJsonSafe(OC_CONFIG_PATH)
  return config?.models?.providers?.[PROVIDER_KEY] || null
}

/**
 * Read lm-studio provider from models.json.
 */
export function readModelsJsonLmStudioProvider() {
  const config = readJsonSafe(OC_MODELS_PATH)
  return config?.providers?.[PROVIDER_KEY] || null
}

/**
 * Remove the lm-studio provider from both OC config files.
 * Also removes any matching `lm-studio/...` entries from agent defaults.
 */
export function clearOcLmStudioProvider() {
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
 * Sync the active LM Studio model into both OC config files.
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
  const baseUrl = `http://${host}:${port}/v1`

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
    baseUrl,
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
    baseUrl,
    apiKey: existingModelsProv.apiKey || 'lmstudio',
    api: existingModelsProv.api || 'openai-completions',
    authHeader: existingModelsProv.authHeader ?? false,
    models: [modelEntry],
  }

  writeJson(OC_MODELS_PATH, modelsConfig)

  return { modelEntry, baseUrl }
}

/**
 * Read current LM Studio settings from OC config.
 */
export function getLmStudioSettings() {
  const ocProv = readOcLmStudioProvider()
  let host = '192.168.1.10'
  let port = 1234

  if (ocProv?.baseUrl) {
    try {
      const u = new URL(ocProv.baseUrl)
      host = u.hostname
      port = parseInt(u.port, 10) || 1234
    } catch { /* keep defaults */ }
  }

  const firstModel = ocProv?.models?.[0]

  return {
    host,
    port,
    contextLength: firstModel?.contextWindow ?? 32768,
    maxTokens: firstModel?.maxTokens ?? 4096,
    evalBatchSize: 512,
    flashAttention: true,
    kvCacheOffloadToGpu: true,
  }
}
